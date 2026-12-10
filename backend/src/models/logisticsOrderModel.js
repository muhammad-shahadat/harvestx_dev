// FR-35d, FR-26c, FR-27a: the orders operations staff act on. No owner filter: the route requires
// `logistics`. Contact numbers are not in the queues; findOrderContacts serves them (FR-1f).

// Each stage is a fixed filter and order, chosen by name from this list, never built from input.
// awaiting_plan: agreed and unpaid, with no charge or schedule yet (FR-26c). Orders whose payment
// period is about to end come first; an order already past it is about to expire, so it is left
// out. awaiting_assignment: paid and not on a run (FR-23f, FR-27a), oldest payment first. A
// shipment released by a cancelled run waits here again.
const STAGES = {
  awaiting_plan: {
    filter: `o.order_status IN ('awaiting_aggregation', 'awaiting_payment')
        AND o.payment_status = 'unpaid' AND dp.order_id IS NULL
        AND (o.order_status <> 'awaiting_payment' OR o.payment_deadline_at > now())`,
    orderBy: 'o.payment_deadline_at NULLS LAST, o.created_at, o.id',
  },
  awaiting_assignment: {
    filter: `o.order_status = 'confirmed' AND o.payment_status = 'paid'
        AND NOT EXISTS (SELECT 1 FROM shipments sh
                         WHERE sh.order_id = o.id
                           AND (sh.run_id IS NOT NULL OR sh.status <> 'scheduled'))`,
    orderBy: 'o.paid_at, o.id',
  },
};

const stageOf = (stage) => {
  const found = STAGES[stage];
  if (!found) {
    throw new Error(`Unknown logistics stage: ${stage}`);
  }
  return found;
};

// The crop leaves from its listing's place, or from the farmer's when the order has no listing
// (step 21). The route's base fee is the guide for the delivery charge (FR-26b, FR-38a).
const SELECT = `SELECT o.id, o.order_number, o.order_status, o.payment_status, o.delivery_status,
            o.aggregation_deadline_at, o.payment_deadline_at, o.confirmed_at, o.paid_at,
            o.created_at,
            s.version AS snapshot_version, s.crop_id, s.crop_name_bn, s.crop_name_en, s.unit_code,
            s.quantity, s.quantity_kg, s.subtotal, s.platform_charge, s.delivery_charge,
            s.discount, s.total_payable, s.requested_delivery_date,
            json_build_object('district_id', od.id, 'district_name_bn', od.name_bn,
                              'district_name_en', od.name_en, 'upazila_id', ou.id,
                              'upazila_name_bn', ou.name_bn, 'upazila_name_en', ou.name_en)
              AS origin,
            s.delivery_address AS destination,
            CASE WHEN r.id IS NULL THEN NULL
                 ELSE json_build_object('id', r.id, 'base_fee', r.base_fee::text,
                                        'is_active', r.is_active) END AS route,
            dp.order_id IS NOT NULL AS has_delivery_plan, dp.delivery_charge AS plan_delivery_charge,
            dp.pickup_window_start, dp.pickup_window_end, dp.delivery_window_start,
            dp.delivery_window_end, dp.set_by AS plan_set_by, dp.set_at AS plan_set_at,
            pp.order_id IS NOT NULL AS has_pickup_preparation, pp.pickup_location,
            pp.pickup_window_start AS ready_window_start, pp.pickup_window_end AS ready_window_end,
            pp.package_count, pp.ready_at`;

const FROM = `FROM orders o
       JOIN order_snapshots s  ON s.id = o.current_snapshot_id
       JOIN farmer_profiles fp ON fp.user_id = o.farmer_id
       LEFT JOIN listings l    ON l.id = o.listing_id
       CROSS JOIN LATERAL (
         SELECT CASE WHEN l.district_id IS NOT NULL THEN l.district_id ELSE fp.district_id END
                  AS district_id,
                CASE WHEN l.district_id IS NOT NULL THEN l.upazila_id ELSE fp.upazila_id END
                  AS upazila_id
       ) org
       JOIN districts od       ON od.id = org.district_id
       LEFT JOIN upazilas ou   ON ou.id = org.upazila_id
       LEFT JOIN delivery_routes r
              ON r.origin_district_id = org.district_id
             AND r.destination_district_id = (s.delivery_address ->> 'district_id')::smallint
       LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
       LEFT JOIN pickup_preparations pp  ON pp.order_id = o.id`;

export const countLogisticsOrders = async (client, stage) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM orders o
       LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
      WHERE ${stageOf(stage).filter}`,
  );
  return rows[0].total;
};

export const findLogisticsOrders = async (client, stage, { limit, offset }) => {
  const { filter, orderBy } = stageOf(stage);
  const { rows } = await client.query(
    `${SELECT}
       ${FROM}
      WHERE ${filter}
      ORDER BY ${orderBy}
      LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
};

export const findLogisticsOrderById = async (client, orderId) => {
  const { rows } = await client.query(`${SELECT} ${FROM} WHERE o.id = $1`, [orderId]);
  return rows[0] ?? null;
};

// FR-1f, FR-27a, FR-29c: the numbers operations may pass to the assigned delivery partner. Staff
// only (the route requires `logistics`); no party query selects another user's number.
export const findOrderContacts = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id AS order_id, o.order_number, o.order_status, o.delivery_status,
            json_build_object('id', b.id, 'full_name', b.full_name,
                              'mobile_number', b.mobile_number,
                              'business_name', bp.business_name,
                              'contact_person', bp.contact_person,
                              'business_mobile', bp.business_mobile) AS buyer,
            json_build_object('id', f.id, 'full_name', f.full_name,
                              'mobile_number', f.mobile_number) AS farmer,
            s.delivery_address, pp.pickup_location, pp.pickup_window_start, pp.pickup_window_end
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
       JOIN users b           ON b.id = o.buyer_id
       JOIN buyer_profiles bp ON bp.user_id = o.buyer_id
       JOIN users f           ON f.id = o.farmer_id
       LEFT JOIN pickup_preparations pp ON pp.order_id = o.id
      WHERE o.id = $1`,
    [orderId],
  );
  return rows[0] ?? null;
};
