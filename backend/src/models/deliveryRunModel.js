// FR-27a: delivery runs. Staff data, so there is no owner filter; the route requires `logistics`.
//
// Lock order: the run, then the orders on it in id order. Every change of a run's status locks
// those orders too, so a shipment action, which locks only its order, never sees the run change
// under it.

const SELECT_RUN = `SELECT r.id, r.partner_id, p.name AS partner_name,
            p.contact_phone AS partner_contact_phone, p.vehicle_type AS partner_vehicle_type,
            r.vehicle_reg, r.run_date, r.district_id, d.name_bn AS district_name_bn,
            d.name_en AS district_name_en, r.status, r.created_by, r.created_at, r.updated_at,
            (SELECT count(*)::int FROM shipments sh WHERE sh.run_id = r.id) AS shipment_count
       FROM delivery_runs r
       JOIN delivery_partners p ON p.id = r.partner_id
       JOIN districts d         ON d.id = r.district_id`;

const FILTER = `($1::text IS NULL OR r.status = $1)
        AND ($2::date IS NULL OR r.run_date = $2)
        AND ($3::smallint IS NULL OR r.district_id = $3)
        AND ($4::uuid IS NULL OR r.partner_id = $4)`;

const filterValues = ({ status, runDate, districtId, partnerId }) => [
  status,
  runDate,
  districtId,
  partnerId,
];

export const countDeliveryRuns = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM delivery_runs r WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findDeliveryRuns = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `${SELECT_RUN}
      WHERE ${FILTER}
      ORDER BY r.run_date DESC, r.created_at DESC, r.id
      LIMIT $5 OFFSET $6`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

export const findDeliveryRunById = async (client, runId) => {
  const { rows } = await client.query(`${SELECT_RUN} WHERE r.id = $1`, [runId]);
  return rows[0] ?? null;
};

// What the run carries. No mobile numbers: they have their own screen (FR-1f).
export const findRunShipments = async (client, runId) => {
  const { rows } = await client.query(
    `SELECT sh.id, sh.order_id, o.order_number, sh.status, sh.failed_attempts, sh.scheduled_at,
            sh.delivered_at, o.order_status, o.payment_status, o.delivery_status,
            s.crop_name_bn, s.crop_name_en, s.unit_code, s.quantity,
            s.delivery_address AS destination, pp.pickup_location, pp.package_count, pp.ready_at,
            dp.pickup_window_start, dp.pickup_window_end, dp.delivery_window_start,
            dp.delivery_window_end
       FROM shipments sh
       JOIN orders o            ON o.id = sh.order_id
       JOIN order_snapshots s   ON s.id = o.current_snapshot_id
       LEFT JOIN pickup_preparations pp  ON pp.order_id = o.id
       LEFT JOIN order_delivery_plans dp ON dp.order_id = o.id
      WHERE sh.run_id = $1
      ORDER BY sh.scheduled_at, sh.id`,
    [runId],
  );
  return rows;
};

export const lockDeliveryRun = async (client, runId) => {
  const { rows } = await client.query(
    `SELECT id, partner_id, status, run_date FROM delivery_runs WHERE id = $1 FOR UPDATE`,
    [runId],
  );
  return rows[0] ?? null;
};

export const isRunDateAllowed = async (client, runDate) => {
  const { rows } = await client.query('SELECT $1::date >= dhaka_today() AS ok', [runDate]);
  return rows[0].ok;
};

export const insertDeliveryRun = async (client, run, createdBy) => {
  const { rows } = await client.query(
    `INSERT INTO delivery_runs (partner_id, vehicle_reg, run_date, district_id, created_by)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, partner_id, status, run_date`,
    [run.partnerId, run.vehicleReg, run.runDate, run.districtId, createdBy],
  );
  return rows[0];
};

export const setDeliveryRunStatus = async (client, runId, { from, to }) => {
  const { rowCount } = await client.query(
    'UPDATE delivery_runs SET status = $3 WHERE id = $1 AND status = $2',
    [runId, from, to],
  );
  return rowCount > 0;
};
