// FR-19, FR-21, FR-40g. An order belongs to its buyer and its farmer and to nobody else: every
// party query takes the asking user's id as $1 and matches it against one of the two columns.
// The farmer is matched as the order's farmer whatever their current role (decision 19).

export const insertOrder = async (
  client,
  { buyerId, farmerId, listingId, source, conversationId, offerId, buyerNote },
) => {
  const { rows } = await client.query(
    `INSERT INTO orders (buyer_id, farmer_id, listing_id, source, conversation_id, offer_id,
                         buyer_note)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id, order_number`,
    [buyerId, farmerId, listingId, source, conversationId, offerId, buyerNote],
  );
  return rows[0];
};

// The acceptance deadline comes from the snapshot's own copy of the setting, so the order and
// its terms always agree on the period that applied (FR-38b, FR-20c).
export const linkFirstSnapshot = async (client, buyerId, orderId, snapshotId) => {
  await client.query(
    `UPDATE orders o
        SET current_snapshot_id = s.id,
            acceptance_deadline_at = o.created_at + make_interval(
              hours => (s.settings_used #>> '{acceptance_period_hours,value}')::int)
       FROM order_snapshots s
      WHERE o.id = $2 AND o.buyer_id = $1 AND s.id = $3 AND s.order_id = o.id`,
    [buyerId, orderId, snapshotId],
  );
};

// FR-19c: no delivery before today in Dhaka or before the crop is available.
export const isDeliveryDateAllowed = async (client, date, availabilityDate) => {
  const { rows } = await client.query(
    'SELECT $1::date >= greatest(dhaka_today(), $2::date) AS ok',
    [date, availabilityDate],
  );
  return rows[0].ok;
};

const IS_PARTY = '(o.buyer_id = $1 OR o.farmer_id = $1)';

// Only public profile columns of the other party (FR-1f).
const PARTY_COLUMNS = `o.id, o.order_number, o.source, o.listing_id, o.conversation_id, o.offer_id,
         CASE WHEN o.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role,
         o.order_status, o.payment_status, o.delivery_status, o.acceptance_status,
         o.acceptance_deadline_at, o.change_confirm_deadline_at, o.aggregation_deadline_at,
         o.payment_deadline_at, o.created_at, o.updated_at,
         json_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role,
                           'is_verified_farmer', p.is_verified_farmer AND p.role = 'farmer',
                           'business_name', p.business_name, 'business_type', p.business_type)
           AS counterpart,
         s.version AS snapshot_version, s.crop_id, s.crop_name_bn, s.crop_name_en, s.unit_code,
         s.quantity, s.unit_price, s.subtotal, s.platform_charge, s.delivery_charge, s.discount,
         s.total_payable, s.commission_rate, s.requested_delivery_date`;

const PARTY_JOINS = `FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       JOIN user_public_profiles p
         ON p.id = CASE WHEN o.buyer_id = $1 THEN o.farmer_id ELSE o.buyer_id END`;

const PARTY_FILTER = `${IS_PARTY} AND ($2::order_status IS NULL OR o.order_status = $2)`;

export const countPartyOrders = async (client, userId, { status }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM orders o WHERE ${PARTY_FILTER}`,
    [userId, status],
  );
  return rows[0].total;
};

export const findPartyOrders = async (client, userId, { status }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${PARTY_COLUMNS}
       ${PARTY_JOINS}
      WHERE ${PARTY_FILTER}
      ORDER BY o.created_at DESC, o.id
      LIMIT $3 OFFSET $4`,
    [userId, status, limit, offset],
  );
  return rows;
};

// The rest of the current terms, the plan operations set (FR-26d) and any change waiting for the
// buyer (FR-20d). At most one proposal is pending per order (partial unique index).
const DETAIL_COLUMNS = `o.buyer_note, o.refund_total, o.inspection_ends_at,
         o.accepted_by_farmer_at, o.confirmed_at, o.paid_at, o.delivered_at,
         o.buyer_accepted_at,
         s.variety, s.description, s.farmer_grade, s.photo_storage_key, s.packaging,
         s.unit_kg_equivalent, s.quantity_kg, s.promotion_id, s.delivery_address,
         s.cancellation_policy_version, s.adjustment_policy_version,
         s.settlement_policy_version, s.quantity_tolerance_pct,
         dp.order_id IS NOT NULL AS has_delivery_plan, dp.pickup_window_start,
         dp.pickup_window_end, dp.delivery_window_start, dp.delivery_window_end,
         dp.set_at AS delivery_plan_set_at,
         cp.id AS change_id, cp.quantity AS change_quantity, cp.unit_price AS change_unit_price,
         cp.delivery_date AS change_delivery_date, cp.deadline_at AS change_deadline_at,
         cp.created_at AS change_created_at`;

const DETAIL_JOINS = `LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
       LEFT JOIN order_change_proposals cp ON cp.order_id = o.id AND cp.status = 'pending'`;

export const findPartyOrderById = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${PARTY_COLUMNS}, ${DETAIL_COLUMNS}
       ${PARTY_JOINS}
       ${DETAIL_JOINS}
      WHERE o.id = $2 AND ${IS_PARTY}`,
    [userId, orderId],
  );
  return rows[0] ?? null;
};

// FR-22a: the policy versions this order was placed under.
export const findPartyOrderPolicyVersions = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT s.cancellation_policy_version, s.adjustment_policy_version,
            s.settlement_policy_version
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $2 AND ${IS_PARTY}`,
    [userId, orderId],
  );
  return rows[0] ?? null;
};

// Staff oversight (FR-2f, FR-36e). No owner filter: the route requires a staff permission.
const ADMIN_FILTER = `($1::order_status IS NULL OR o.order_status = $1)
        AND ($2::payment_status IS NULL OR o.payment_status = $2)
        AND ($3::uuid IS NULL OR o.buyer_id = $3 OR o.farmer_id = $3)
        AND ($4::text IS NULL OR o.order_number = $4)`;

const adminFilterValues = ({ orderStatus, paymentStatus, userId, orderNumber }) => [
  orderStatus,
  paymentStatus,
  userId,
  orderNumber,
];

export const countAdminOrders = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM orders o WHERE ${ADMIN_FILTER}`,
    adminFilterValues(filter),
  );
  return rows[0].total;
};

export const findAdminOrders = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT o.id, o.order_number, o.source, o.listing_id, o.buyer_id, b.full_name AS buyer_name,
            b.business_name AS buyer_business_name, b.account_status AS buyer_account_status,
            o.farmer_id, f.full_name AS farmer_name, f.account_status AS farmer_account_status,
            o.order_status, o.payment_status, o.delivery_status, o.acceptance_status,
            s.crop_id, s.crop_name_bn, s.crop_name_en, s.unit_code, s.quantity, s.unit_price,
            s.subtotal, s.total_payable, o.created_at, o.updated_at
       FROM orders o
       JOIN order_snapshots s      ON s.id = o.current_snapshot_id
       JOIN user_public_profiles b ON b.id = o.buyer_id
       JOIN user_public_profiles f ON f.id = o.farmer_id
      WHERE ${ADMIN_FILTER}
      ORDER BY o.created_at DESC, o.id
      LIMIT $5 OFFSET $6`,
    [...adminFilterValues(filter), limit, offset],
  );
  return rows;
};

// Staff may see contact details (FR-1f).
const partyForStaff = (alias) => `json_build_object(
           'id', ${alias}.id, 'full_name', ${alias}.full_name, 'email', ${alias}.email,
           'mobile_number', ${alias}.mobile_number, 'role', ${alias}.role,
           'account_status', ${alias}.account_status)`;

export const findAdminOrderById = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.order_number, o.source, o.listing_id, o.conversation_id, o.offer_id,
            o.current_snapshot_id, o.buyer_note, o.order_status, o.payment_status,
            o.delivery_status, o.acceptance_status, o.refund_total, o.payout_state,
            o.aggregation_pool_id, o.counted_kg, o.shortfall_choice,
            o.acceptance_deadline_at, o.change_confirm_deadline_at, o.aggregation_deadline_at,
            o.wait_until, o.payment_deadline_at, o.inspection_ends_at, o.accepted_by_farmer_at,
            o.confirmed_at, o.paid_at, o.delivered_at, o.buyer_accepted_at, o.created_at,
            o.updated_at,
            ${partyForStaff('b')} AS buyer, bp.business_name AS buyer_business_name,
            ${partyForStaff('f')} AS farmer,
            dp.order_id IS NOT NULL AS has_delivery_plan, dp.delivery_charge AS plan_delivery_charge,
            dp.pickup_window_start, dp.pickup_window_end, dp.delivery_window_start,
            dp.delivery_window_end, dp.set_by AS delivery_plan_set_by,
            dp.set_at AS delivery_plan_set_at,
            cp.id AS change_id, cp.quantity AS change_quantity, cp.unit_price AS change_unit_price,
            cp.delivery_date AS change_delivery_date, cp.deadline_at AS change_deadline_at,
            cp.created_at AS change_created_at
       FROM orders o
       JOIN users b               ON b.id = o.buyer_id
       JOIN buyer_profiles bp     ON bp.user_id = o.buyer_id
       JOIN users f               ON f.id = o.farmer_id
       ${DETAIL_JOINS}
      WHERE o.id = $1`,
    [orderId],
  );
  return rows[0] ?? null;
};
