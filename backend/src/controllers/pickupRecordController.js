import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import { DELIVERY_UPLOAD_FOLDER, EVIDENCE_FIELD } from '../config/delivery.js';
import { withTx } from '../config/db.js';
import {
  getPartyPickupRecord,
  preparePickupRecord,
  recordPickup,
} from '../services/pickupRecordService.js';
import { checkDocuments, withUploadedImages } from '../services/uploadService.js';
import { successResponse } from '../utils/response.js';

// FR-28c: some handover evidence, a photo or the farmer's acknowledgement, or both.
const assertHandoverEvidence = (req, acknowledged) => {
  if (acknowledged || (req.files?.[EVIDENCE_FIELD]?.length ?? 0) > 0) {
    return;
  }
  const message = "Add a handover photo or record the farmer's acknowledgement";
  throw createHttpError(422, message, {
    code: 'HANDOVER_EVIDENCE_REQUIRED',
    errors: [{ field: EVIDENCE_FIELD, message }],
  });
};

// FR-28a to FR-28f. Check, upload, then write: the photos upload between the two transactions.
export const handleRecordPickup = async (req, res) => {
  const data = matchedData(req);
  const pickup = {
    pickedUpAt: data.picked_up_at ?? null,
    packageCount: data.package_count,
    actualQuantity: data.actual_quantity,
    operatorGrade: data.operator_grade,
    farmerAcknowledged: data.farmer_acknowledged,
    notes: data.notes ?? null,
  };
  assertHandoverEvidence(req, pickup.farmerAcknowledged);
  const limits = await withTx((client) => preparePickupRecord(client, data.id));
  const files = checkDocuments(req.files, [{ name: EVIDENCE_FIELD, required: false }], limits);
  const actor = { actorId: req.user.id, ip: req.ip ?? null };
  const payload = await withUploadedImages(files, { folder: DELIVERY_UPLOAD_FOLDER }, (assets) =>
    withTx((client) => recordPickup(client, actor, data.id, pickup, assets)),
  );
  successResponse(res, { status: 201, message: 'Pickup recorded', payload });
};

// FR-28a to FR-28c: either party of the order.
export const handleGetOrderPickupRecord = async (req, res) => {
  const { id } = matchedData(req);
  const payload = await withTx((client) => getPartyPickupRecord(client, req.user.id, id));
  successResponse(res, { payload });
};
