// The price gap and savings view (FR-42). It shows market-wide figures that belong to no user. All
// arithmetic stays in SQL on numeric values, and every number leaves as text.

const NO_DATA = 'No recent data';

// $1 crop ids.
// FR-42a, FR-34f: for the farm-gate and the Dhaka retail price, the latest current observation in an
// active market. One real entry, not a blend, so that it has one source and date (FR-42f).
// FR-42b: the median is the mean of the middle one or two rows, because percentile_cont would pass
// money through a float.
const FIGURES_CTE = `
  wanted AS (
    SELECT id, name_bn, name_en FROM crops WHERE id = ANY($1::int[])
  ),
  observed AS (
    SELECT DISTINCT ON (p.crop_id, p.price_type)
           p.crop_id, p.price_type, p.price_per_kg, p.source, p.observed_on,
           m.id AS market_id, m.name_bn AS market_name_bn, m.name_en AS market_name_en
      FROM current_price_entries p
      JOIN markets m ON m.id = p.market_id AND m.is_active
     WHERE p.crop_id = ANY($1::int[])
       AND (p.price_type = 'farm_gate' OR (p.price_type = 'retail' AND m.is_dhaka_reference))
     ORDER BY p.crop_id, p.price_type, p.observed_on DESC, p.created_at DESC, p.id
  ),
  asking AS (
    SELECT l.crop_id, l.asking_price / un.kg_equivalent AS per_kg,
           row_number() OVER (PARTITION BY l.crop_id
                              ORDER BY l.asking_price / un.kg_equivalent, l.id) AS position,
           count(*) OVER (PARTITION BY l.crop_id) AS total
      FROM live_listings l
      JOIN units un ON un.id = l.unit_id
     WHERE l.crop_id = ANY($1::int[]) AND l.asking_price IS NOT NULL
  ),
  median AS (
    SELECT crop_id, total, round(avg(per_kg), 4) AS per_kg
      FROM asking
     WHERE position IN ((total + 1) / 2, (total + 2) / 2)
     GROUP BY crop_id, total
  ),
  minimum AS (
    SELECT (value #>> '{}')::int AS listings
      FROM current_business_settings
     WHERE key = 'savings.min_listings'
  ),
  figures AS (
    SELECT w.id AS crop_id, w.name_bn, w.name_en,
           f.price_per_kg AS farm_gate_per_kg,
           r.price_per_kg AS retail_per_kg,
           CASE WHEN md.total >= mn.listings THEN md.per_kg END AS harvestx_per_kg,
           jsonb_build_object(
             'price_per_kg', f.price_per_kg::text, 'source', f.source, 'date', f.observed_on,
             'market_id', f.market_id, 'market_name_bn', f.market_name_bn,
             'market_name_en', f.market_name_en, 'is_estimate', true,
             'message', CASE WHEN f.price_per_kg IS NULL THEN '${NO_DATA}' END
           ) AS farm_gate,
           jsonb_build_object(
             'price_per_kg', r.price_per_kg::text, 'source', r.source, 'date', r.observed_on,
             'market_id', r.market_id, 'market_name_bn', r.market_name_bn,
             'market_name_en', r.market_name_en, 'is_estimate', true,
             'message', CASE WHEN r.price_per_kg IS NULL THEN '${NO_DATA}' END
           ) AS dhaka_retail,
           jsonb_build_object(
             'price_per_kg', CASE WHEN md.total >= mn.listings THEN md.per_kg::text END,
             'price_label', 'listed_asking_prices',
             'source', CASE WHEN md.total >= mn.listings THEN 'HarvestX listed asking prices' END,
             'date', CASE WHEN md.total >= mn.listings THEN dhaka_today() END,
             'listing_count', coalesce(md.total, 0), 'is_estimate', true,
             'message', CASE WHEN md.total >= mn.listings THEN NULL ELSE '${NO_DATA}' END
           ) AS harvestx
      FROM wanted w
      LEFT JOIN observed f  ON f.crop_id = w.id AND f.price_type = 'farm_gate'
      LEFT JOIN observed r  ON r.crop_id = w.id AND r.price_type = 'retail'
      LEFT JOIN median md   ON md.crop_id = w.id
      LEFT JOIN minimum mn  ON true
  )`;

export const countPriceGapCrops = async (client) => {
  const { rows } = await client.query('SELECT count(*)::int AS total FROM crops WHERE is_active');
  return rows[0].total;
};

export const findPriceGapCropIds = async (client, { limit, offset }) => {
  const { rows } = await client.query(
    'SELECT id FROM crops WHERE is_active ORDER BY name_en, id LIMIT $1 OFFSET $2',
    [limit, offset],
  );
  return rows.map((row) => row.id);
};

export const findPriceGaps = async (client, cropIds) => {
  const { rows } = await client.query(
    `WITH ${FIGURES_CTE}
     SELECT crop_id, name_bn AS crop_name_bn, name_en AS crop_name_en,
            farm_gate, dhaka_retail, harvestx
       FROM figures
      ORDER BY name_en, crop_id`,
    [cropIds],
  );
  return rows;
};

// One statement, so the prices, the assumptions and the earnings come from the same snapshot.
// $1 holds the one crop id, $2 the viewer's quantity or null.
// FR-42c: the weight deduction comes off first and the commission is charged on what is left. Each
// line is rounded to paisa before the net, so the lines shown always add up. HarvestX takes no
// transport because the buyer pays it. Any missing input leaves the whole comparison null (FR-42g).
export const findCropPriceGap = async (client, cropId, quantityKg) => {
  const { rows } = await client.query(
    `WITH ${FIGURES_CTE},
     settings AS (
       SELECT key, value #>> '{}' AS value,
              (effective_from AT TIME ZONE 'Asia/Dhaka')::date AS since
         FROM current_business_settings
        WHERE key IN ('savings.default_sample_kg', 'savings.min_listings',
                      'savings.weight_deduction_pct', 'savings.traditional_commission_pct',
                      'savings.traditional_transport_per_kg', 'savings.harvestx_commission_pct',
                      'commission_rate')
     ),
     -- FR-42d: an unset HarvestX commission follows the configured commission rate (FR-38a).
     used AS (
       SELECT substr(key, length('savings.') + 1) AS name, value::numeric AS value, since,
              'business_settings:' || key AS source
         FROM settings
        WHERE key LIKE 'savings.%' AND key <> 'savings.harvestx_commission_pct'
       UNION ALL
       SELECT 'harvestx_commission_pct',
              coalesce(own.value::numeric, rate.value::numeric * 100),
              CASE WHEN own.value IS NULL THEN rate.since ELSE own.since END,
              'business_settings:'
                || CASE WHEN own.value IS NULL THEN 'commission_rate'
                        ELSE 'savings.harvestx_commission_pct' END
         FROM (SELECT 1) one
         LEFT JOIN settings own  ON own.key = 'savings.harvestx_commission_pct'
         LEFT JOIN settings rate ON rate.key = 'commission_rate'
     ),
     inputs AS (
       SELECT coalesce($2::numeric,
                       max(value) FILTER (WHERE name = 'default_sample_kg')) AS quantity,
              max(value) FILTER (WHERE name = 'weight_deduction_pct') AS deduction_pct,
              max(value) FILTER (WHERE name = 'traditional_commission_pct') AS traditional_pct,
              max(value) FILTER (WHERE name = 'traditional_transport_per_kg') AS transport_per_kg,
              max(value) FILTER (WHERE name = 'harvestx_commission_pct') AS harvestx_pct
         FROM used
     ),
     gross AS (
       SELECT i.*,
              round(f.farm_gate_per_kg * i.quantity, 2) AS traditional_gross,
              round(f.harvestx_per_kg * i.quantity, 2) AS harvestx_gross
         FROM figures f
        CROSS JOIN inputs i
        WHERE num_nulls(f.farm_gate_per_kg, f.harvestx_per_kg, i.quantity, i.deduction_pct,
                        i.traditional_pct, i.transport_per_kg, i.harvestx_pct) = 0
     ),
     deducted AS (
       SELECT g.*, round(g.traditional_gross * g.deduction_pct / 100, 2) AS weight_deduction,
              round(g.quantity * g.transport_per_kg, 2) AS transport,
              round(g.harvestx_gross * g.harvestx_pct / 100, 2) AS harvestx_commission
         FROM gross g
     ),
     charged AS (
       SELECT d.*, round((d.traditional_gross - d.weight_deduction) * d.traditional_pct / 100, 2)
                AS traditional_commission
         FROM deducted d
     ),
     earned AS (
       SELECT jsonb_build_object(
                'is_estimate', true,
                'traditional', jsonb_build_object(
                  'gross', traditional_gross::text,
                  'weight_deduction', weight_deduction::text,
                  'commission', traditional_commission::text,
                  'transport', transport::text,
                  'net', (traditional_gross - weight_deduction - traditional_commission
                          - transport)::text),
                'harvestx', jsonb_build_object(
                  'gross', harvestx_gross::text,
                  'commission', harvestx_commission::text,
                  'net', (harvestx_gross - harvestx_commission)::text)
              ) AS earnings
         FROM charged
     )
     SELECT f.crop_id, f.name_bn AS crop_name_bn, f.name_en AS crop_name_en,
            f.farm_gate, f.dhaka_retail, f.harvestx,
            (SELECT jsonb_object_agg(name, jsonb_build_object(
                      'value', trim_scale(value)::text, 'source', source, 'date', since,
                      'is_estimate', true,
                      'message', CASE WHEN value IS NULL THEN '${NO_DATA}' END))
               FROM used) AS assumptions,
            trim_scale(i.quantity)::text AS quantity_kg,
            $2::numeric IS NULL AS is_default_quantity,
            e.earnings,
            CASE WHEN e.earnings IS NULL THEN '${NO_DATA}' END AS earnings_message
       FROM figures f
      CROSS JOIN inputs i
       LEFT JOIN earned e ON true`,
    [[cropId], quantityKg],
  );
  return rows[0] ?? null;
};
