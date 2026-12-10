import { Router } from 'express';
import {
  handleCreateDeliveryPartner,
  handleListDeliveryPartners,
  handleUpdateDeliveryPartner,
} from '../controllers/deliveryPartnerController.js';
import {
  handleAddRunShipment,
  handleCancelDeliveryRun,
  handleCompleteDeliveryRun,
  handleCreateDeliveryRun,
  handleDispatchDeliveryRun,
  handleGetDeliveryRun,
  handleListDeliveryRuns,
} from '../controllers/deliveryRunController.js';
import {
  handleGetShipment,
  handleListShipments,
  handleRecordFailedAttempt,
  handleRecordReceiptProof,
  handleResolveShipmentException,
  handleUpdateShipmentStatus,
} from '../controllers/shipmentController.js';
import { handleRecordPickup } from '../controllers/pickupRecordController.js';
import { EVIDENCE_FIELD, MAX_PICKUP_PHOTOS, PROOF_FIELD } from '../config/delivery.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import {
  failedAttemptLimiter,
  pickupRecordLimiter,
  receiptProofLimiter,
} from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import {
  createDeliveryPartnerValidator,
  listDeliveryPartnersValidator,
  updateDeliveryPartnerValidator,
} from '../validators/deliveryPartnerValidator.js';
import {
  addRunShipmentValidator,
  createDeliveryRunValidator,
  deliveryRunIdValidator,
  listDeliveryRunsValidator,
} from '../validators/deliveryRunValidator.js';
import {
  failedAttemptValidator,
  listShipmentsValidator,
  receiptProofValidator,
  resolveExceptionValidator,
  shipmentIdValidator,
  statusUpdateValidator,
} from '../validators/shipmentValidator.js';
import { pickupRecordValidator } from '../validators/pickupRecordValidator.js';

// FR-22d to FR-22f, FR-27a, FR-27b, FR-29, FR-35d: operations staff (an administrator or logistics
// operator holding `logistics`). The answers hold addresses and partner numbers, so they are never
// cached. The guards are listed per route: this router is mounted at /logistics, beside others.
const logisticsDeliveryRoute = Router();

const staff = [
  noStore,
  authenticate,
  requireRole('admin', 'logistics_operator'),
  requirePermission('logistics'),
];

const read = (path, validator, handler) =>
  logisticsDeliveryRoute.get(path, staff, validator, validate, handler);
const write = (path, validator, handler) =>
  logisticsDeliveryRoute.post(path, staff, validator, validate, handler);

read('/delivery-partners', listDeliveryPartnersValidator, handleListDeliveryPartners);
write('/delivery-partners', createDeliveryPartnerValidator, handleCreateDeliveryPartner);
logisticsDeliveryRoute.patch(
  '/delivery-partners/:id',
  staff,
  updateDeliveryPartnerValidator,
  validate,
  handleUpdateDeliveryPartner,
);

read('/delivery-runs', listDeliveryRunsValidator, handleListDeliveryRuns);
write('/delivery-runs', createDeliveryRunValidator, handleCreateDeliveryRun);
read('/delivery-runs/:id', deliveryRunIdValidator, handleGetDeliveryRun);
write('/delivery-runs/:id/shipments', addRunShipmentValidator, handleAddRunShipment);
write('/delivery-runs/:id/dispatch', deliveryRunIdValidator, handleDispatchDeliveryRun);
write('/delivery-runs/:id/complete', deliveryRunIdValidator, handleCompleteDeliveryRun);
write('/delivery-runs/:id/cancel', deliveryRunIdValidator, handleCancelDeliveryRun);

read('/shipments', listShipmentsValidator, handleListShipments);
read('/shipments/:id', shipmentIdValidator, handleGetShipment);
write('/shipments/:id/status-updates', statusUpdateValidator, handleUpdateShipmentStatus);
logisticsDeliveryRoute.post(
  '/shipments/:id/failed-attempts',
  staff,
  failedAttemptLimiter,
  uploadImages([{ name: EVIDENCE_FIELD, maxCount: 1 }]),
  failedAttemptValidator,
  validate,
  handleRecordFailedAttempt,
);
// FR-28a to FR-28f: the goods are collected; handover photos are optional when the farmer
// acknowledged the handover (pickupRecordController).
logisticsDeliveryRoute.post(
  '/shipments/:id/pickup-record',
  staff,
  pickupRecordLimiter,
  uploadImages([{ name: EVIDENCE_FIELD, maxCount: MAX_PICKUP_PHOTOS }]),
  pickupRecordValidator,
  validate,
  handleRecordPickup,
);
// FR-22c, FR-22e, FR-29a: leaving a delivery exception is an administrator's decision.
logisticsDeliveryRoute.post(
  '/shipments/:id/resolve-exception',
  noStore,
  authenticate,
  requireRole('admin'),
  requirePermission('logistics'),
  resolveExceptionValidator,
  validate,
  handleResolveShipmentException,
);
logisticsDeliveryRoute.post(
  '/shipments/:id/receipt-proofs',
  staff,
  receiptProofLimiter,
  uploadImages([{ name: PROOF_FIELD, maxCount: 1 }]),
  receiptProofValidator,
  validate,
  handleRecordReceiptProof,
);

export default logisticsDeliveryRoute;
