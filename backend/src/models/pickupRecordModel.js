// FR-28a to FR-28c. A pickup record belongs to its shipment and so to its order. Writes are staff
// only (the route requires `logistics`) and act on a shipment whose order the caller has locked.
// Party reads join the order and filter by its buyer or farmer.

const RETURNED_COLUMNS = `id, shipment_id, picked_up_at, package_count, actual_quantity, actual_kg,
         operator_grade, farmer_acknowledged, recorded_by, created_at`;

// actual_kg is worked out from the order's own unit (the current snapshot), never sent by the
// client. shipment_id is unique, so a second record for a shipment is refused (23505). Returns null
// when the weight would not fit its column.
export const insertPickupRecord = async (
  client,
  { shipmentId, orderId, pickedUpAt, packageCount, actualQuantity, operatorGrade, farmerAcknowledged,
    recordedBy },
) => {
  const { rows } = await client.query(
    `INSERT INTO pickup_records (shipment_id, picked_up_at, package_count, actual_quantity,
                                 actual_kg, operator_grade, farmer_acknowledged, recorded_by)
     SELECT $1, coalesce($3::timestamptz, now()), $4, $5::numeric,
            round($5::numeric * s.unit_kg_equivalent, 3), $6::grade, $7, $8
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $2 AND round($5::numeric * s.unit_kg_equivalent, 3) <= 99999999999.999
     RETURNING ${RETURNED_COLUMNS}`,
    [
      shipmentId,
      orderId,
      pickedUpAt,
      packageCount,
      actualQuantity,
      operatorGrade,
      farmerAcknowledged,
      recordedBy,
    ],
  );
  return rows[0] ?? null;
};

// FR-28c: the handover photos.
export const insertPickupRecordAttachment = async (client, pickupRecordId, attachmentId) => {
  await client.query(
    `INSERT INTO pickup_record_attachments (pickup_record_id, attachment_id) VALUES ($1, $2)`,
    [pickupRecordId, attachmentId],
  );
};

// Staff: the photos of a record, for signed links (FR-40d).
export const findPickupRecordAttachments = async (client, pickupRecordId) => {
  const { rows } = await client.query(
    `SELECT a.id, a.storage_key, a.mime_type
       FROM pickup_record_attachments pa
       JOIN attachments a ON a.id = pa.attachment_id
      WHERE pa.pickup_record_id = $1
      ORDER BY a.created_at, a.id`,
    [pickupRecordId],
  );
  return rows;
};

// FR-28a to FR-28c, FR-40g: what either party of the order sees. The recording operator and the
// handover photos stay with staff. A row with no pickup record yet still proves the order is the
// caller's.
export const findPartyPickupRecord = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT o.id AS order_id, o.order_number,
            CASE WHEN o.buyer_id = $1 THEN 'buyer' ELSE 'farmer' END AS my_role,
            s.unit_code, s.quantity_tolerance_pct,
            pr.id AS pickup_record_id, pr.picked_up_at, pr.package_count, pr.actual_quantity,
            pr.actual_kg, pr.operator_grade, pr.farmer_acknowledged,
            qa.id AS adjustment_id, qa.kind, qa.ordered_qty, qa.actual_qty, qa.within_tolerance,
            qa.extra_charge, qa.buyer_decision, qa.price_adjustment,
            qa.created_at AS adjustment_created_at, qa.updated_at AS adjustment_updated_at
       FROM orders o
       JOIN order_snapshots s            ON s.id = o.current_snapshot_id
       LEFT JOIN shipments sh            ON sh.order_id = o.id
       LEFT JOIN pickup_records pr       ON pr.shipment_id = sh.id
       LEFT JOIN quantity_adjustments qa ON qa.pickup_record_id = pr.id
      WHERE o.id = $2 AND (o.buyer_id = $1 OR o.farmer_id = $1)`,
    [userId, orderId],
  );
  return rows[0] ?? null;
};
