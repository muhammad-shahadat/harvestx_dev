import { valueAsText } from './businessSettingModel.js';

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
