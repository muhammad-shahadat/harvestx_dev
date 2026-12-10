// FR-35. Read-only summaries. The farmer, buyer and general-user queries take the caller's id from
// req.user and filter by it (FR-40g). The staff queries at the end have no owner filter: each is
// run only after the matching permission was checked.

const rowsOf = async (client, sql, values = []) => (await client.query(sql, values)).rows;

const toCounts = (rows) => Object.fromEntries(rows.map((row) => [row.status, row.total]));

// Which side of an order the caller is on. Chosen by name, never built from input.
const SIDES = { farmer: 'o.farmer_id', buyer: 'o.buyer_id' };

const sideOf = (side) => {
  if (!Object.hasOwn(SIDES, side)) {
    throw new Error(`Unknown order side: ${side}`);
  }
  return SIDES[side];
};

export const countOwnOrdersByStatus = async (client, side, userId) =>
  toCounts(
    await rowsOf(
      client,
      `SELECT o.order_status AS status, count(*)::int AS total
         FROM orders o WHERE ${sideOf(side)} = $1 GROUP BY o.order_status`,
      [userId],
    ),
  );

export const findOwnRecentOrders = (client, side, userId, limit) =>
  rowsOf(
    client,
    `SELECT o.id, o.order_number, o.order_status, o.payment_status, o.delivery_status,
            o.acceptance_status, s.crop_name_bn, s.crop_name_en, s.quantity, s.unit_code,
            s.total_payable, o.created_at, o.updated_at
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE ${sideOf(side)} = $1
      ORDER BY o.updated_at DESC, o.id DESC
      LIMIT $2`,
    [userId, limit],
  );

export const countOwnUnreadMessages = async (client, userId) => {
  const [row] = await rowsOf(
    client,
    `SELECT count(*)::int AS total
       FROM conversations c
       JOIN messages m ON m.conversation_id = c.id
      WHERE (c.buyer_id = $1 OR c.farmer_id = $1)
        AND m.sender_id <> $1
        AND m.created_at > coalesce(
              CASE WHEN c.buyer_id = $1 THEN c.buyer_last_read_at ELSE c.farmer_last_read_at END,
              '-infinity')`,
    [userId],
  );
  return row.total;
};

export const countOwnListingsByStatus = async (client, farmerId) =>
  toCounts(
    await rowsOf(
      client,
      'SELECT status, count(*)::int AS total FROM listings WHERE farmer_id = $1 GROUP BY status',
      [farmerId],
    ),
  );

export const findOwnRecentListings = (client, farmerId, limit) =>
  rowsOf(
    client,
    `SELECT l.id, l.status, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
            l.available_quantity, un.code AS unit_code, l.asking_price, l.availability_date,
            l.updated_at
       FROM listings l
       LEFT JOIN crops c ON c.id = l.crop_id
       JOIN units un     ON un.id = l.unit_id
      WHERE l.farmer_id = $1
      ORDER BY l.updated_at DESC, l.id DESC
      LIMIT $2`,
    [farmerId, limit],
  );

export const sumOwnPayoutsByStatus = (client, farmerId) =>
  rowsOf(
    client,
    `SELECT status, count(*)::int AS count, sum(amount)::numeric(20,2) AS total_amount
       FROM payouts WHERE farmer_id = $1 GROUP BY status ORDER BY status`,
    [farmerId],
  );

export const findOwnRecentPayouts = (client, farmerId, limit) =>
  rowsOf(
    client,
    `SELECT y.id, y.order_id, o.order_number, y.amount, y.currency, y.status, y.paid_on,
            y.attempt_no, y.updated_at
       FROM payouts y
       JOIN orders o ON o.id = y.order_id
      WHERE y.farmer_id = $1
      ORDER BY y.updated_at DESC, y.id DESC
      LIMIT $2`,
    [farmerId, limit],
  );

export const countOwnOffersByStatus = async (client, farmerId) =>
  toCounts(
    await rowsOf(
      client,
      `SELECT status, count(*)::int AS total
         FROM demand_offers WHERE farmer_id = $1 GROUP BY status`,
      [farmerId],
    ),
  );

// The required-by date is checked as well as the status: the expiry job may be behind (FR-41g).
const DEMAND_STATUS = `CASE WHEN d.status = 'open' AND d.required_by < dhaka_today()
              THEN 'expired' ELSE d.status::text END`;

// FR-35a: the demand requests the farmer answered, each with the farmer's own offer only.
export const findOwnRecentOffers = (client, farmerId, limit) =>
  rowsOf(
    client,
    `SELECT f.id, f.status, f.quantity, un.code AS unit_code, f.price_per_unit, f.available_on,
            f.updated_at,
            json_build_object('id', d.id, 'status', ${DEMAND_STATUS},
                              'crop_name_bn', c.name_bn, 'crop_name_en', c.name_en,
                              'quantity', d.quantity::text, 'unit_code', du.code,
                              'required_by', d.required_by) AS demand_request
       FROM demand_offers f
       JOIN demand_requests d ON d.id = f.demand_id
       JOIN crops c           ON c.id = d.crop_id
       JOIN units un          ON un.id = f.unit_id
       JOIN units du          ON du.id = d.unit_id
      WHERE f.farmer_id = $1
      ORDER BY f.updated_at DESC, f.id DESC
      LIMIT $2`,
    [farmerId, limit],
  );

export const countOwnDemandsByStatus = async (client, buyerId) =>
  toCounts(
    await rowsOf(
      client,
      `SELECT ${DEMAND_STATUS} AS status, count(*)::int AS total
         FROM demand_requests d WHERE d.buyer_id = $1 GROUP BY 1`,
      [buyerId],
    ),
  );

// FR-35b. Withdrawn and removed offers are not offers received.
export const findOwnRecentDemands = (client, buyerId, limit) =>
  rowsOf(
    client,
    `SELECT d.id, ${DEMAND_STATUS} AS status, c.name_bn AS crop_name_bn,
            c.name_en AS crop_name_en, d.quantity, un.code AS unit_code, d.required_by,
            (SELECT count(*)::int FROM demand_offers f
              WHERE f.demand_id = d.id AND f.status IN ('active', 'locked')) AS offer_count,
            d.created_at
       FROM demand_requests d
       JOIN crops c  ON c.id = d.crop_id
       JOIN units un ON un.id = d.unit_id
      WHERE d.buyer_id = $1
      ORDER BY d.created_at DESC, d.id DESC
      LIMIT $2`,
    [buyerId, limit],
  );

export const sumOwnPaymentsByStatus = (client, buyerId) =>
  rowsOf(
    client,
    `SELECT p.status, count(*)::int AS count, sum(p.amount)::numeric(20,2) AS total_amount
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.buyer_id = $1
      GROUP BY p.status ORDER BY p.status`,
    [buyerId],
  );

export const findOwnRecentPayments = (client, buyerId, limit) =>
  rowsOf(
    client,
    `SELECT p.id, p.order_id, o.order_number, p.amount, p.currency, p.status, p.initiated_at,
            p.verified_at
       FROM payments p
       JOIN orders o ON o.id = p.order_id
      WHERE o.buyer_id = $1
      ORDER BY p.initiated_at DESC, p.id DESC
      LIMIT $2`,
    [buyerId, limit],
  );

export const countOwnShipmentsByStatus = async (client, buyerId) =>
  toCounts(
    await rowsOf(
      client,
      `SELECT sh.status, count(*)::int AS total
         FROM shipments sh
         JOIN orders o ON o.id = sh.order_id
        WHERE o.buyer_id = $1
        GROUP BY sh.status`,
      [buyerId],
    ),
  );

export const findOwnRecentShipments = (client, buyerId, limit) =>
  rowsOf(
    client,
    `SELECT sh.id, sh.order_id, o.order_number, sh.status, sh.scheduled_at, sh.delivered_at,
            sh.updated_at
       FROM shipments sh
       JOIN orders o ON o.id = sh.order_id
      WHERE o.buyer_id = $1
      ORDER BY sh.updated_at DESC, sh.id DESC
      LIMIT $2`,
    [buyerId, limit],
  );

// FR-35e: the newest application of each kind. No documents and no deciding administrator.
export const findOwnLatestApplications = (client, userId) =>
  rowsOf(
    client,
    `SELECT DISTINCT ON (kind) id, kind, status, decision_reason, submitted_at, decided_at
       FROM role_applications
      WHERE user_id = $1
      ORDER BY kind, submitted_at DESC, id DESC`,
    [userId],
  );

// --- Staff sections (FR-35c, FR-35d) ----------------------------------------------------------

// `from` is fixed text written in this file.
const countOf = async (client, from) =>
  (await rowsOf(client, `SELECT count(*)::int AS total FROM ${from}`))[0].total;

const countByStatus = async (client, table) =>
  toCounts(
    await rowsOf(client, `SELECT status, count(*)::int AS total FROM ${table} GROUP BY status`),
  );

export const findPendingApplications = async (client, limit) => ({
  count: await countOf(client, `role_applications WHERE status = 'pending'`),
  items: await rowsOf(
    client,
    `SELECT a.id, a.user_id, u.full_name AS applicant_name, a.kind, a.submitted_at
       FROM role_applications a
       JOIN users u ON u.id = a.user_id
      WHERE a.status = 'pending'
      ORDER BY a.submitted_at, a.id
      LIMIT $1`,
    [limit],
  ),
});

export const findOpenReports = async (client, limit) => ({
  count: await countOf(client, `reports WHERE status IN ('open', 'under_review')`),
  items: await rowsOf(
    client,
    `SELECT id, reason, status, created_at FROM reports
      WHERE status IN ('open', 'under_review')
      ORDER BY created_at, id
      LIMIT $1`,
    [limit],
  ),
});

export const findOpenComplaints = async (client, limit) => ({
  count: await countOf(client, `complaints WHERE status <> 'resolved'`),
  items: await rowsOf(
    client,
    `SELECT k.id, k.order_id, o.order_number, k.type, k.status, k.created_at
       FROM complaints k
       JOIN orders o ON o.id = k.order_id
      WHERE k.status <> 'resolved'
      ORDER BY k.created_at, k.id
      LIMIT $1`,
    [limit],
  ),
});

// Refunds still needing somebody.
export const findRefundWork = async (client, limit) => ({
  counts: await countByStatus(client, 'refunds'),
  items: await rowsOf(
    client,
    `SELECT f.id, f.order_id, o.order_number, f.amount, f.currency, f.category, f.status,
            f.created_at
       FROM refunds f
       JOIN orders o ON o.id = f.order_id
      WHERE f.status <> 'processed'
      ORDER BY f.created_at, f.id
      LIMIT $1`,
    [limit],
  ),
});

// Payouts on their way, and failed or reversed ones nothing has re-initiated (FR-32c).
export const findPayoutWork = async (client, limit) => ({
  counts: await countByStatus(client, 'payouts'),
  items: await rowsOf(
    client,
    `SELECT y.id, y.order_id, o.order_number, y.amount, y.currency, y.status, y.attempt_no,
            y.created_at
       FROM payouts y
       JOIN orders o ON o.id = y.order_id
      WHERE y.status IN ('pending', 'processing')
         OR (y.status IN ('failed', 'reversed')
             AND NOT EXISTS (SELECT 1 FROM payouts r WHERE r.retry_of_id = y.id))
      ORDER BY y.created_at, y.id
      LIMIT $1`,
    [limit],
  ),
});

export const countPoolsByStatus = (client) => countByStatus(client, 'aggregation_pools');
export const countShipmentsByStatus = (client) => countByStatus(client, 'shipments');
export const countRunsByStatus = (client) => countByStatus(client, 'delivery_runs');

// A cancelled order leaves its shipment row behind, so the order's state is checked too.
const AWAITING_PICKUP = `sh.status = 'scheduled' AND sh.run_id IS NOT NULL
        AND o.order_status = 'confirmed'`;
const OPEN_EXCEPTION = `sh.status = 'delivery_exception'
        AND o.order_status NOT IN ('cancelled', 'completed')`;

const shipmentWork = async (client, filter, limit) => ({
  count: await countOf(client, `shipments sh JOIN orders o ON o.id = sh.order_id WHERE ${filter}`),
  items: await rowsOf(
    client,
    `SELECT sh.id, sh.order_id, o.order_number, sh.status, sh.run_id, dr.run_date,
            dr.status AS run_status, sh.failed_attempts, sh.updated_at
       FROM shipments sh
       JOIN orders o              ON o.id = sh.order_id
       LEFT JOIN delivery_runs dr ON dr.id = sh.run_id
      WHERE ${filter}
      ORDER BY dr.run_date NULLS LAST, sh.updated_at, sh.id
      LIMIT $1`,
    [limit],
  ),
});

export const findPickups = (client, limit) => shipmentWork(client, AWAITING_PICKUP, limit);
export const findDeliveryExceptions = (client, limit) => shipmentWork(client, OPEN_EXCEPTION, limit);

// FR-35d, FR-17c: the caller's own notices of one type.
export const findOwnNoticesOfType = async (client, userId, type, limit) => {
  const [unread] = await rowsOf(
    client,
    `SELECT count(*)::int AS total FROM notifications
      WHERE user_id = $1 AND type = $2 AND read_at IS NULL`,
    [userId, type],
  );
  const items = await rowsOf(
    client,
    `SELECT id, type, params, entity_type, entity_id, read_at, created_at
       FROM notifications
      WHERE user_id = $1 AND type = $2
      ORDER BY id DESC
      LIMIT $3`,
    [userId, type, limit],
  );
  return { unread_count: unread.total, items };
};
