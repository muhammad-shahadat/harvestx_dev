import { valueAsText } from './businessSettingModel.js';
import { scopeFilter, scopeValue } from './orderModel.js';

// FR-21a, FR-38b. Version 1 of an order's terms. Every amount is computed here in SQL from the
// quantity, the agreed unit price and the current business settings; nothing comes from the
// client but the quantity and the proposed price (FR-19c). The settings read are stored in
// settings_used, so later steps use exactly these values.
//
// Returns null when an amount would not fit its column; the caller refuses the order.
export const insertFirstSnapshot = async (
  client,
  { orderId, listing, quantity, unitPrice, deliveryAddress, requestedDeliveryDate, policies,
    settingKeys, createdBy },
) => {
  const { rows } = await client.query(
    `WITH settings AS (
       SELECT jsonb_object_agg(key, jsonb_build_object('value', value, 'version', version)) AS used
         FROM current_business_settings
        WHERE key = ANY($20::text[])
     ),
     amounts AS (
       SELECT st.used,
              round($13::numeric * $14::numeric, 2) AS subtotal,
              round($13::numeric * $12::numeric, 3) AS quantity_kg
         FROM settings st
     ),
     charged AS (
       SELECT a.*,
              CASE a.used #>> '{platform_charge,value,mode}'
                WHEN 'flat'    THEN (a.used #>> '{platform_charge,value,amount}')::numeric
                WHEN 'percent' THEN round(a.subtotal * (a.used #>> '{platform_charge,value,rate}')::numeric, 2)
              END AS platform_charge
         FROM amounts a
     )
     INSERT INTO order_snapshots (
       order_id, version, crop_id, crop_name_bn, crop_name_en, variety, description,
       farmer_grade, photo_storage_key, packaging, unit_code, unit_kg_equivalent, quantity,
       quantity_kg, unit_price, subtotal, delivery_charge, platform_charge, discount,
       total_payable, commission_rate, delivery_address, requested_delivery_date,
       cancellation_policy_version, adjustment_policy_version, settlement_policy_version,
       quantity_tolerance_pct, settings_used, created_by)
     SELECT $1::uuid, 1, $2::integer, $3::text, $4::text, $5::text, $6::text, $7::grade,
            $8::text, $9::jsonb, $10::text, $12::numeric, $13::numeric,
            c.quantity_kg, $14::numeric, c.subtotal, NULL, c.platform_charge, 0,
            c.subtotal + c.platform_charge,
            (c.used #>> '{commission_rate,value}')::numeric,
            $15::jsonb, $16::date, $17::integer, $18::integer, $19::integer,
            (c.used #>> '{quantity_tolerance_pct,value}')::numeric,
            c.used, $11::uuid
       FROM charged c
      WHERE c.subtotal + c.platform_charge <= 999999999999.99
        AND c.quantity_kg <= 99999999999.999
     RETURNING id`,
    [
      orderId,
      listing.crop_id,
      listing.crop_name_bn,
      listing.crop_name_en,
      listing.variety,
      listing.description,
      listing.farmer_grade,
      listing.cover_storage_key,
      listing.packaging === null ? null : JSON.stringify(listing.packaging),
      listing.unit_code,
      createdBy,
      listing.unit_kg_equivalent,
      quantity,
      unitPrice,
      JSON.stringify(deliveryAddress),
      requestedDeliveryDate,
      policies.cancellation,
      policies.adjustment,
      policies.settlement,
      settingKeys,
    ],
  );
  return rows[0]?.id ?? null;
};

// FR-20d, FR-21a, FR-26c: confirmed changes and a delivery plan become a new version. The current
// one is retired first (the only update the versioning trigger allows), because one version per
// order may be current. The buyer confirms changes (a party scope); operations set the plan
// (STAFF_SCOPE, behind requirePermission).
export const retireCurrentSnapshot = async (client, scope, orderId) => {
  await client.query(
    `UPDATE order_snapshots s
        SET is_current = false
       FROM orders o
      WHERE o.id = $1 AND ${scopeFilter(2)} AND s.id = o.current_snapshot_id AND s.is_current`,
    [orderId, scopeValue(scope)],
  );
};

// A copy of the version the order points at, with the agreed quantity, price and date. Amounts are
// worked out again from that version's own settings_used, never from today's settings (FR-38b).
// Returns null when an amount would not fit its column.
export const insertNextSnapshot = async (
  client,
  buyerId,
  orderId,
  { quantity, unitPrice, deliveryDate, createdBy },
) => {
  const { rows } = await client.query(
    `WITH base AS (
       SELECT s.order_id, s.version, s.crop_id, s.crop_name_bn, s.crop_name_en, s.variety,
              s.description, s.farmer_grade, s.photo_storage_key, s.packaging, s.unit_code,
              s.unit_kg_equivalent, s.delivery_charge, s.discount, s.promotion_id,
              s.commission_rate, s.delivery_address, s.cancellation_policy_version,
              s.adjustment_policy_version, s.settlement_policy_version,
              s.quantity_tolerance_pct, s.settings_used,
              coalesce($3::numeric, s.quantity) AS new_quantity,
              coalesce($4::numeric, s.unit_price) AS new_unit_price,
              coalesce($5::date, s.requested_delivery_date) AS new_delivery_date
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $2 AND o.buyer_id = $1
     ),
     amounts AS (
       SELECT b.*,
              round(b.new_quantity * b.new_unit_price, 2) AS new_subtotal,
              round(b.new_quantity * b.unit_kg_equivalent, 3) AS new_quantity_kg
         FROM base b
     ),
     charged AS (
       SELECT a.*,
              CASE a.settings_used #>> '{platform_charge,value,mode}'
                WHEN 'flat'    THEN (a.settings_used #>> '{platform_charge,value,amount}')::numeric
                WHEN 'percent' THEN round(a.new_subtotal
                                          * (a.settings_used #>> '{platform_charge,value,rate}')::numeric, 2)
              END AS new_platform_charge
         FROM amounts a
     ),
     totals AS (
       SELECT c.*,
              greatest(c.new_subtotal + c.new_platform_charge + coalesce(c.delivery_charge, 0)
                       - c.discount, 0) AS new_total
         FROM charged c
     )
     INSERT INTO order_snapshots (
       order_id, version, crop_id, crop_name_bn, crop_name_en, variety, description,
       farmer_grade, photo_storage_key, packaging, unit_code, unit_kg_equivalent, quantity,
       quantity_kg, unit_price, subtotal, delivery_charge, platform_charge, discount,
       promotion_id, total_payable, commission_rate, delivery_address, requested_delivery_date,
       cancellation_policy_version, adjustment_policy_version, settlement_policy_version,
       quantity_tolerance_pct, settings_used, created_by)
     SELECT t.order_id, t.version + 1, t.crop_id, t.crop_name_bn, t.crop_name_en, t.variety,
            t.description, t.farmer_grade, t.photo_storage_key, t.packaging, t.unit_code,
            t.unit_kg_equivalent, t.new_quantity, t.new_quantity_kg, t.new_unit_price,
            t.new_subtotal, t.delivery_charge, t.new_platform_charge, t.discount, t.promotion_id,
            t.new_total, t.commission_rate, t.delivery_address, t.new_delivery_date,
            t.cancellation_policy_version, t.adjustment_policy_version,
            t.settlement_policy_version, t.quantity_tolerance_pct, t.settings_used, $6::uuid
       FROM totals t
      WHERE t.new_total <= 999999999999.99
        AND t.new_subtotal + t.new_platform_charge <= 999999999999.99
        AND t.new_quantity_kg <= 99999999999.999
     RETURNING id, version`,
    [buyerId, orderId, quantity, unitPrice, deliveryDate, createdBy],
  );
  return rows[0] ?? null;
};

// FR-26c, FR-23a, FR-23c, decision 13: operations set the delivery charge, and the discount is
// fixed now. The quantity, price and platform charge stay those of the version the order points
// at. Of the promotions running now that match the delivery district, the crop and the minimum
// subtotal, the one worth most to the buyer applies; a discount never exceeds the subtotal. With
// none, the version has no promotion and no discount (FR-23c).
//
// Staff only: the route requires `logistics`. Returns null when the total would not fit.
export const insertPlannedSnapshot = async (client, orderId, { deliveryCharge, createdBy }) => {
  const { rows } = await client.query(
    `WITH base AS (
       SELECT s.order_id, s.version, s.crop_id, s.crop_name_bn, s.crop_name_en, s.variety,
              s.description, s.farmer_grade, s.photo_storage_key, s.packaging, s.unit_code,
              s.unit_kg_equivalent, s.quantity, s.quantity_kg, s.unit_price, s.subtotal,
              s.platform_charge, s.commission_rate, s.delivery_address, s.requested_delivery_date,
              s.cancellation_policy_version, s.adjustment_policy_version,
              s.settlement_policy_version, s.quantity_tolerance_pct, s.settings_used
         FROM orders o
         JOIN order_snapshots s ON s.id = o.current_snapshot_id
        WHERE o.id = $1
     ),
     promotion AS (
       SELECT p.id,
              least(CASE p.kind WHEN 'percent' THEN round(b.subtotal * p.value / 100, 2)
                                ELSE p.value END,
                    b.subtotal) AS amount
         FROM promotions p
         CROSS JOIN base b
        WHERE p.is_active AND p.starts_at <= now() AND p.ends_at > now()
          AND (p.district_id IS NULL
               OR p.district_id = (b.delivery_address ->> 'district_id')::smallint)
          AND (p.crop_id IS NULL OR p.crop_id = b.crop_id)
          AND (p.min_subtotal IS NULL OR b.subtotal >= p.min_subtotal)
        ORDER BY amount DESC, p.id
        LIMIT 1
     ),
     totals AS (
       SELECT b.*, $2::numeric AS new_delivery_charge, p.id AS new_promotion_id,
              coalesce(p.amount, 0) AS new_discount,
              b.subtotal + b.platform_charge + $2::numeric - coalesce(p.amount, 0) AS new_total
         FROM base b
         LEFT JOIN promotion p ON true
     )
     INSERT INTO order_snapshots (
       order_id, version, crop_id, crop_name_bn, crop_name_en, variety, description,
       farmer_grade, photo_storage_key, packaging, unit_code, unit_kg_equivalent, quantity,
       quantity_kg, unit_price, subtotal, delivery_charge, platform_charge, discount,
       promotion_id, total_payable, commission_rate, delivery_address, requested_delivery_date,
       cancellation_policy_version, adjustment_policy_version, settlement_policy_version,
       quantity_tolerance_pct, settings_used, created_by)
     SELECT t.order_id, t.version + 1, t.crop_id, t.crop_name_bn, t.crop_name_en, t.variety,
            t.description, t.farmer_grade, t.photo_storage_key, t.packaging, t.unit_code,
            t.unit_kg_equivalent, t.quantity, t.quantity_kg, t.unit_price, t.subtotal,
            t.new_delivery_charge, t.platform_charge, t.new_discount, t.new_promotion_id,
            t.new_total, t.commission_rate, t.delivery_address, t.requested_delivery_date,
            t.cancellation_policy_version, t.adjustment_policy_version,
            t.settlement_policy_version, t.quantity_tolerance_pct, t.settings_used, $3::uuid
       FROM totals t
      WHERE t.new_total <= 999999999999.99
     RETURNING id, version, delivery_charge, discount, promotion_id, total_payable`,
    [orderId, deliveryCharge, createdBy],
  );
  return rows[0] ?? null;
};

// The foreign key from the order to its current snapshot is deferred, so the order may point at
// the new version before COMMIT checks it.
export const pointToSnapshot = async (client, scope, orderId, snapshotId) => {
  await client.query(
    `UPDATE orders o SET current_snapshot_id = $3 WHERE o.id = $1 AND ${scopeFilter(2)}`,
    [orderId, scopeValue(scope), snapshotId],
  );
};

// settings_used is { key: { value, version } }; numbers go out as text, like the settings
// screens, so money and rates never become JS floats.
const SETTINGS_USED = `(SELECT jsonb_object_agg(kv.key, jsonb_build_object(
                     'value', ${valueAsText("(kv.value -> 'value')")},
                     'version', kv.value -> 'version'))
               FROM jsonb_each(s.settings_used) kv) AS settings_used`;

// Staff oversight (FR-2f): every version, newest first.
export const findSnapshotsForAdmin = async (client, orderId) => {
  const { rows } = await client.query(
    `SELECT s.id, s.version, s.is_current, s.crop_id, s.crop_name_bn, s.crop_name_en, s.variety,
            s.description, s.farmer_grade, s.photo_storage_key, s.packaging, s.unit_code,
            s.unit_kg_equivalent, s.quantity, s.quantity_kg, s.unit_price, s.subtotal,
            s.delivery_charge, s.platform_charge, s.discount, s.promotion_id, s.total_payable,
            s.commission_rate, s.delivery_address, s.requested_delivery_date,
            s.cancellation_policy_version, s.adjustment_policy_version,
            s.settlement_policy_version, s.quantity_tolerance_pct, ${SETTINGS_USED},
            s.created_by, s.created_at
       FROM order_snapshots s
      WHERE s.order_id = $1
      ORDER BY s.version DESC`,
    [orderId],
  );
  return rows;
};
