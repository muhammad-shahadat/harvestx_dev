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

// --- State changes (FR-20, FR-22b) -------------------------------------------------------------
//
// Every change first locks the order row through one of the lock queries below, which also prove
// that the caller is the order's farmer, its buyer or one of the two. Locks are always taken
// orders first, then listings, so two changes never wait on each other in a circle.

// Writes are scoped like reads. A party scope matches the order's buyer or farmer; STAFF_SCOPE is
// only for the admin route (requirePermission) and jobs, which select rows by verified values.
export const STAFF_SCOPE = Object.freeze({ staff: true });

export const scopeValue = (scope) => {
  if (scope.staff === true) {
    return null;
  }
  if (!scope.partyId) {
    throw new Error('A party scope needs the acting user id');
  }
  return scope.partyId;
};

export const scopeFilter = (index) =>
  `($${index}::uuid IS NULL OR o.buyer_id = $${index} OR o.farmer_id = $${index})`;

// The deadline checks use the database clock, the one the expiry jobs use.
const LOCK_COLUMNS = `o.id, o.order_number, o.buyer_id, o.farmer_id, o.listing_id, o.order_status,
         o.payment_status, o.delivery_status, o.acceptance_status,
         o.inspection_ends_at > now() AS within_inspection_period,
         o.acceptance_deadline_at > now() AS within_acceptance_period,
         o.payment_deadline_at <= now() AS payment_period_ended,
         o.aggregation_pool_id, o.shortfall_choice,
         o.aggregation_deadline_at <= now() AS aggregation_deadline_passed,
         o.aggregation_deadline_at + make_interval(
           hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int) > now()
           AS within_shortfall_answer_period,
         EXISTS (SELECT 1 FROM payments p
                  WHERE p.order_id = o.id AND p.status IN ('initiated', 'pending'))
           AS has_open_payment,
         s.id AS snapshot_id, s.version AS snapshot_version, s.quantity, s.unit_price,
         s.requested_delivery_date, s.cancellation_policy_version, s.adjustment_policy_version,
         s.settlement_policy_version`;

// The owner filter is chosen from this fixed list, never built from input.
const LOCK_FILTERS = {
  farmer: 'o.farmer_id = $1',
  buyer: 'o.buyer_id = $1',
  party: '(o.buyer_id = $1 OR o.farmer_id = $1)',
};

const lockOrderAs = (side) => async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${LOCK_COLUMNS},
            CASE WHEN o.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $2 AND ${LOCK_FILTERS[side]}
        FOR UPDATE OF o`,
    [userId, orderId],
  );
  return rows[0] ?? null;
};

export const lockFarmerOrder = lockOrderAs('farmer');
export const lockBuyerOrder = lockOrderAs('buyer');
export const lockPartyOrder = lockOrderAs('party');

// FR-2f, FR-36e: staff act on any order; the route requires user_management.
export const lockOrderForStaff = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${LOCK_COLUMNS},
            b.account_status AS buyer_account_status, f.account_status AS farmer_account_status
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       JOIN users b ON b.id = o.buyer_id
       JOIN users f ON f.id = o.farmer_id
      WHERE o.id = $1
        FOR UPDATE OF o`,
    [orderId],
  );
  return rows[0] ?? null;
};

// Conditional on the status the caller saw, so a change never lands twice.
export const setOrderStatus = async (client, scope, orderId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE orders o SET order_status = $3
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.order_status = $4`,
    [orderId, scopeValue(scope), to, from],
  );
  return rowCount > 0;
};

// The pool an order counts in, before the order is locked: a pooled order is locked after its pool
// (see aggregationPoolModel.js).
export const findOrderPoolId = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT o.aggregation_pool_id FROM orders o WHERE o.id = $1 AND ${scopeFilter(2)}`,
    [orderId, scopeValue(scope)],
  );
  return rows[0]?.aggregation_pool_id ?? null;
};

// FR-16, FR-17a: an order pools by its listing's district (the progress a buyer sees on the
// listing page, FR-18a) and its crop, in kg (FR-16b). An order with no listing (step 21) pools by
// its farmer's district.
export const findOrderPoolKey = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT coalesce(l.district_id, fp.district_id) AS district_id, s.crop_id, s.quantity_kg
       FROM orders o
       JOIN order_snapshots s  ON s.id = o.current_snapshot_id
       JOIN farmer_profiles fp ON fp.user_id = o.farmer_id
       LEFT JOIN listings l    ON l.id = o.listing_id
      WHERE o.id = $1 AND ${scopeFilter(2)}`,
    [orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// FR-17a, FR-20e: the agreed order waits for its district total. It counts from now, and waits
// until its own deadline (the snapshot's copy of the setting, FR-38b).
export const moveToAwaitingAggregation = async (
  client,
  scope,
  orderId,
  { from, poolId, acceptedAt = null },
) => {
  const { rowCount } = await client.query(
    `UPDATE orders o
        SET order_status = 'awaiting_aggregation',
            accepted_by_farmer_at = coalesce($4::timestamptz, now()),
            aggregation_pool_id = $5, counted_kg = s.quantity_kg, counted_at = now(),
            aggregation_deadline_at = now() + make_interval(
              hours => (s.settings_used #>> '{aggregation_deadline_hours,value}')::int)
       FROM order_snapshots s
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.order_status = $3
        AND s.id = o.current_snapshot_id AND o.aggregation_pool_id IS NULL`,
    [orderId, scopeValue(scope), from, acceptedAt, poolId],
  );
  return rowCount > 0;
};

// FR-17e: an order agreed after its pool reached the threshold still counts in it.
export const markOrderCounted = async (client, scope, orderId, poolId) => {
  const { rowCount } = await client.query(
    `UPDATE orders o
        SET aggregation_pool_id = $3, counted_kg = s.quantity_kg, counted_at = now()
       FROM order_snapshots s
      WHERE o.id = $1 AND ${scopeFilter(2)} AND s.id = o.current_snapshot_id
        AND o.aggregation_pool_id IS NULL`,
    [orderId, scopeValue(scope), poolId],
  );
  return rowCount > 0;
};

// FR-17b, FR-16d: every waiting order of the pool is confirmed, each with its own payment period,
// and its stock stays held for that period (FR-20e). Call with the pool locked: the status check
// then confirms each order exactly once (FR-17d).
export const confirmWaitingPoolOrders = async (client, poolId) => {
  const { rows } = await client.query(
    `WITH confirmed AS (
       UPDATE orders o
          SET order_status = 'awaiting_payment', confirmed_at = now(),
              payment_deadline_at = now() + make_interval(
                hours => (s.settings_used #>> '{payment_period_hours,value}')::int)
         FROM order_snapshots s
        WHERE o.aggregation_pool_id = $1 AND o.order_status = 'awaiting_aggregation'
          AND s.id = o.current_snapshot_id
       RETURNING o.id, o.order_number, o.buyer_id, o.farmer_id, o.payment_deadline_at
     ),
     held AS (
       UPDATE stock_reservations r
          SET expires_at = c.payment_deadline_at, updated_at = now()
         FROM confirmed c
        WHERE r.order_id = c.id AND r.status = 'active'
     )
     SELECT id, order_number, buyer_id, farmer_id, payment_deadline_at
       FROM confirmed
      ORDER BY id`,
    [poolId],
  );
  return rows;
};

// FR-18c: the buyer chose. Waiting keeps the order counted for the waiting period (the snapshot's
// copy of the setting); cancelling ends it. Conditional on no earlier choice.
export const setShortfallChoice = async (client, buyerId, orderId, choice) => {
  const { rows } = await client.query(
    `UPDATE orders o
        SET shortfall_choice = $3::text,
            order_status = CASE WHEN $3::text = 'cancel' THEN 'cancelled'::order_status
                                ELSE o.order_status END,
            wait_until = CASE WHEN $3::text = 'wait' THEN now() + make_interval(
                           hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int)
                         END
       FROM order_snapshots s
      WHERE o.id = $2 AND o.buyer_id = $1 AND s.id = o.current_snapshot_id
        AND o.order_status = 'awaiting_aggregation' AND o.shortfall_choice IS NULL
     RETURNING o.wait_until`,
    [buyerId, orderId, choice],
  );
  return rows[0] ?? null;
};

// FR-18a: the buyer's own order and the totals of its pool, or of the open pool its district and
// crop would join. Never another buyer's order.
export const findBuyerOrderAggregation = async (client, buyerId, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id AS order_id, o.order_status, o.aggregation_pool_id IS NOT NULL AS is_counted,
            o.counted_kg, o.counted_at, o.aggregation_deadline_at,
            o.aggregation_deadline_at <= now() AS deadline_passed, o.shortfall_choice,
            o.wait_until,
            o.aggregation_deadline_at + make_interval(
              hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int)
              AS shortfall_answer_by,
            (o.order_status = 'awaiting_aggregation' AND o.aggregation_deadline_at <= now()
              AND o.shortfall_choice IS NULL
              AND o.aggregation_deadline_at + make_interval(
                    hours => (s.settings_used #>> '{aggregation_wait_hours,value}')::int) > now())
              AS can_choose_shortfall,
            k.district_id, s.crop_id, t.min_kg AS threshold_kg, p.id AS pool_id,
            p.status AS pool_status, p.total_kg, p.reached_at
       FROM orders o
       JOIN order_snapshots s  ON s.id = o.current_snapshot_id
       JOIN farmer_profiles fp ON fp.user_id = o.farmer_id
       LEFT JOIN listings l    ON l.id = o.listing_id
       CROSS JOIN LATERAL (SELECT coalesce(l.district_id, fp.district_id) AS district_id) k
       LEFT JOIN aggregation_pools p
              ON (o.aggregation_pool_id IS NOT NULL AND p.id = o.aggregation_pool_id)
              OR (o.aggregation_pool_id IS NULL AND p.district_id = k.district_id
                  AND p.crop_id = s.crop_id AND p.status IN ('collecting', 'reached'))
       LEFT JOIN aggregation_thresholds t
              ON t.district_id = k.district_id AND t.crop_id = s.crop_id AND t.is_active
      WHERE o.id = $2 AND o.buyer_id = $1`,
    [buyerId, orderId],
  );
  return rows[0] ?? null;
};

// FR-17b, FR-19e, FR-16d: with no aggregation threshold the agreed order goes straight to payment,
// and the payment period starts now. The period is the snapshot's copy of the setting (FR-38b).
export const moveToAwaitingPayment = async (client, scope, orderId, { from, acceptedAt = null }) => {
  const { rows } = await client.query(
    `UPDATE orders o
        SET order_status = 'awaiting_payment',
            accepted_by_farmer_at = coalesce($4::timestamptz, now()),
            confirmed_at = now(),
            payment_deadline_at = now() + make_interval(
              hours => (s.settings_used #>> '{payment_period_hours,value}')::int)
       FROM order_snapshots s
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.order_status = $3
        AND s.id = o.current_snapshot_id
     RETURNING o.payment_deadline_at`,
    [orderId, scopeValue(scope), from, acceptedAt],
  );
  return rows[0]?.payment_deadline_at ?? null;
};

// FR-20d: the order waits for the buyer until the proposal's deadline. Copied in SQL: a JS Date
// would drop the microseconds.
export const markChangesProposed = async (client, farmerId, orderId, proposalId) => {
  const { rowCount } = await client.query(
    `UPDATE orders o
        SET order_status = 'changes_proposed', change_confirm_deadline_at = p.deadline_at
       FROM order_change_proposals p
      WHERE o.id = $1 AND o.farmer_id = $2 AND o.order_status = 'requested'
        AND p.id = $3 AND p.order_id = o.id`,
    [orderId, farmerId, proposalId],
  );
  return rowCount > 0;
};

// FR-20c job. Rows another run holds are skipped, and an expired order no longer matches, so two
// runs never expire an order twice.
export const expireDueRequestedOrders = async (client, limit) => {
  const { rows } = await client.query(
    `WITH due AS (
       SELECT id
         FROM orders
        WHERE order_status = 'requested' AND acceptance_deadline_at <= now()
        ORDER BY acceptance_deadline_at, id
        LIMIT $1
          FOR UPDATE SKIP LOCKED
     )
     UPDATE orders o
        SET order_status = 'expired'
       FROM due
      WHERE o.id = due.id AND o.order_status = 'requested'
     RETURNING o.id, o.order_number, o.buyer_id, o.farmer_id`,
    [limit],
  );
  return rows;
};

// FR-26c, FR-27e: the first delivery plan schedules the order; pickup readiness and the shipment
// stages follow. Conditional, so replacing a plan changes nothing here. Staff only (the route
// requires `logistics`).
export const markDeliveryScheduled = async (client, orderId) => {
  const { rowCount } = await client.query(
    `UPDATE orders SET delivery_status = 'scheduled'
      WHERE id = $1 AND delivery_status = 'not_scheduled'`,
    [orderId],
  );
  return rowCount > 0;
};

// FR-21b, FR-29a: the delivery lifecycle on the order. Conditional on the value the caller saw.
export const setOrderDeliveryStatus = async (client, scope, orderId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE orders o SET delivery_status = $4
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.delivery_status = $3`,
    [orderId, scopeValue(scope), from, to],
  );
  return rowCount > 0;
};

// FR-30a, FR-30g: delivery is recorded apart from acceptance, and the inspection period (the
// snapshot's copy of the setting, FR-38b) starts now. Staff only; call with the order locked.
export const markOrderDelivered = async (client, orderId) => {
  const { rows } = await client.query(
    `UPDATE orders o
        SET delivery_status = 'delivered', delivered_at = now(), acceptance_status = 'pending',
            inspection_ends_at = now() + make_interval(
              hours => (s.settings_used #>> '{inspection_period_hours,value}')::int)
       FROM order_snapshots s
      WHERE o.id = $1 AND s.id = o.current_snapshot_id AND o.order_status = 'confirmed'
     RETURNING o.inspection_ends_at`,
    [orderId],
  );
  return rows[0]?.inspection_ends_at ?? null;
};

// FR-23a, FR-23b, FR-26d: what the order's buyer needs to decide whether, and how much, to pay.
// The buyer only: a farmer or anyone else gets nothing.
export const findBuyerCheckout = async (client, buyerId, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.order_number, o.order_status, o.payment_status, o.delivery_status,
            o.payment_deadline_at, o.payment_deadline_at > now() AS within_payment_period,
            EXISTS (SELECT 1 FROM payments p
                     WHERE p.order_id = o.id AND p.status IN ('initiated', 'pending'))
              AS has_open_payment,
            s.version AS snapshot_version, s.crop_id, s.crop_name_bn, s.crop_name_en, s.variety,
            s.unit_code, s.quantity, s.unit_price, s.subtotal, s.delivery_charge,
            s.platform_charge, s.discount, s.promotion_id, pr.name AS promotion_name,
            pr.kind AS promotion_kind, pr.value AS promotion_value, s.total_payable,
            s.requested_delivery_date, s.delivery_address, s.cancellation_policy_version,
            s.adjustment_policy_version,
            dp.order_id IS NOT NULL AS has_delivery_plan, dp.delivery_window_start,
            dp.delivery_window_end, dp.set_at AS delivery_plan_set_at
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
       LEFT JOIN promotions pr ON pr.id = s.promotion_id
      WHERE o.id = $2 AND o.buyer_id = $1`,
    [buyerId, orderId],
  );
  return rows[0] ?? null;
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

// --- Payment (FR-23, FR-24) ----------------------------------------------------------------------

// The order row for a payment change, locked. A party scope matches the order's buyer or farmer;
// STAFF_SCOPE is for the gateway callback, the expiry job and staff, which select by verified
// values. Call after the order's pool is locked (lockOrderWithPool).
export const lockOrderInScope = async (client, scope, orderId) => {
  const { rows } = await client.query(
    `SELECT ${LOCK_COLUMNS}
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $1 AND ${scopeFilter(2)}
        FOR UPDATE OF o`,
    [orderId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// FR-40g: payments and invoices are the buyer's. Anyone else, the farmer included, finds nothing.
export const findBuyerOrderRef = async (client, buyerId, orderId) => {
  const { rows } = await client.query(
    'SELECT id, order_number FROM orders WHERE id = $2 AND buyer_id = $1',
    [buyerId, orderId],
  );
  return rows[0] ?? null;
};

// FR-27c, decision 19: the order's farmer, whatever their current role.
export const findFarmerOrderRef = async (client, farmerId, orderId) => {
  const { rows } = await client.query(
    'SELECT id, order_number FROM orders WHERE id = $2 AND farmer_id = $1',
    [farmerId, orderId],
  );
  return rows[0] ?? null;
};

// Staff only (the route requires a permission).
export const findOrderRef = async (client, orderId) => {
  const { rows } = await client.query('SELECT id, order_number FROM orders WHERE id = $1', [
    orderId,
  ]);
  return rows[0] ?? null;
};

// FR-32b: mirrors the payout that changed last, for dashboards; the payouts table owns it. Staff
// only (the routes require `payouts`); call with the order locked.
export const setOrderPayoutState = async (client, orderId, status) => {
  await client.query('UPDATE orders SET payout_state = $2 WHERE id = $1', [orderId, status]);
};

// FR-21b: the payment lifecycle on the order. Conditional on the value the caller saw.
export const setOrderPaymentStatus = async (client, scope, orderId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE orders o SET payment_status = $4
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.payment_status = $3`,
    [orderId, scopeValue(scope), from, to],
  );
  return rowCount > 0;
};

// FR-24a, FR-24d: the order is paid. A late payment that was reinstated also moves the order from
// expired back to confirmed. paid_at keeps the first payment's time.
export const markOrderPaid = async (client, scope, orderId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE orders o
        SET order_status = $4, payment_status = 'paid', paid_at = coalesce(o.paid_at, now())
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.order_status = $3`,
    [orderId, scopeValue(scope), from, to],
  );
  return rowCount > 0;
};

// FR-25d, FR-21b: money went back to the buyer. The order is refunded once its processed refunds
// cover everything it was paid, partially refunded before that. Staff only (the routes require
// `refunds`); call with the order locked.
export const addOrderRefund = async (client, orderId, amount) => {
  const { rows } = await client.query(
    `UPDATE orders o
        SET refund_total = o.refund_total + $2::numeric,
            payment_status = CASE WHEN o.refund_total + $2::numeric >= paid.total
                                  THEN 'refunded' ELSE 'partially_refunded' END::payment_status
       FROM (SELECT coalesce(sum(p.amount), 0) AS total
               FROM payments p
              WHERE p.order_id = $1 AND p.status = 'succeeded') paid
      WHERE o.id = $1
     RETURNING o.payment_status, o.refund_total`,
    [orderId, amount],
  );
  return rows[0] ?? null;
};

// FR-23g job. Ids only, without a lock: each order is then locked after its pool, one transaction
// each (lockDueUnpaidOrder). Keyset paging on id, so a run always ends.
export const findDueUnpaidOrderIds = async (client, { afterId, limit }) => {
  const { rows } = await client.query(
    `SELECT id
       FROM orders
      WHERE order_status = 'awaiting_payment' AND payment_deadline_at <= now()
        AND ($1::uuid IS NULL OR id > $1::uuid)
      ORDER BY id
      LIMIT $2`,
    [afterId, limit],
  );
  return rows.map((row) => row.id);
};

// Rechecked under the lock: a payment or another run may have got there first. A row another
// transaction holds is skipped; the next run picks it up.
export const lockDueUnpaidOrder = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT ${LOCK_COLUMNS}
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $1 AND o.order_status = 'awaiting_payment' AND o.payment_deadline_at <= now()
        FOR UPDATE OF o SKIP LOCKED`,
    [orderId],
  );
  return rows[0] ?? null;
};

// --- Acceptance and complaints (FR-30) -----------------------------------------------------------

// FR-30b, FR-30d, FR-30g: acceptance completes the order. `buyer_accepted_at` records only the
// buyer's own acceptance; an automatic one is timed by its history row. Call with the order locked.
export const markDeliveryAccepted = async (client, scope, orderId, status) => {
  const { rowCount } = await client.query(
    `UPDATE orders o
        SET acceptance_status = $3::text::acceptance_status, order_status = 'completed',
            buyer_accepted_at = CASE WHEN $3::text = 'accepted' THEN now() END
      WHERE o.id = $1 AND ${scopeFilter(2)} AND o.order_status = 'confirmed'
        AND o.acceptance_status = 'pending'`,
    [orderId, scopeValue(scope), status],
  );
  return rowCount > 0;
};

// FR-30c: the order's buyer only.
export const markOrderComplained = async (client, buyerId, orderId) => {
  const { rowCount } = await client.query(
    `UPDATE orders SET acceptance_status = 'complained'
      WHERE id = $2 AND buyer_id = $1 AND acceptance_status = 'pending'`,
    [buyerId, orderId],
  );
  return rowCount > 0;
};

// FR-30f: the resolution closes the order. Staff only (the route requires `refunds`).
export const completeComplainedOrder = async (client, orderId) => {
  const { rowCount } = await client.query(
    `UPDATE orders SET order_status = 'completed'
      WHERE id = $1 AND order_status = 'confirmed' AND acceptance_status = 'complained'`,
    [orderId],
  );
  return rowCount > 0;
};

// FR-30d: what the auto-accept job may act on, by the database clock.
const INSPECTION_OVER = `o.acceptance_status = 'pending' AND o.inspection_ends_at <= now()
        AND o.order_status = 'confirmed' AND o.delivery_status = 'delivered'
        AND NOT EXISTS (SELECT 1 FROM complaints c
                         WHERE c.order_id = o.id AND c.status <> 'resolved')`;

export const findDueInspectionOrderIds = async (client, { afterId, limit }) => {
  const { rows } = await client.query(
    `SELECT o.id
       FROM orders o
      WHERE ${INSPECTION_OVER} AND ($1::uuid IS NULL OR o.id > $1::uuid)
      ORDER BY o.id
      LIMIT $2`,
    [afterId, limit],
  );
  return rows.map((row) => row.id);
};

// Rechecked under the lock; a row another transaction holds is skipped until the next run.
export const lockDueInspectionOrder = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id, o.order_number, o.buyer_id, o.farmer_id
       FROM orders o
      WHERE o.id = $1 AND ${INSPECTION_OVER}
        FOR UPDATE OF o SKIP LOCKED`,
    [orderId],
  );
  return rows[0] ?? null;
};
