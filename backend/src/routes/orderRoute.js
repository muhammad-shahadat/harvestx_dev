import { Router } from 'express';
import {
  handleGetOrderAggregation,
  handleShortfallChoice,
} from '../controllers/aggregationController.js';
import { handleCreateCancellationRequest } from '../controllers/cancellationRequestController.js';
import { handleListOrderRefunds } from '../controllers/refundController.js';
import {
  handleGetOrderSettlement,
  handleGetOrderSettlementForStaff,
} from '../controllers/payoutController.js';
import { handleAcceptDelivery, handleCreateComplaint } from '../controllers/complaintController.js';
import {
  COMPLAINT_EVIDENCE_FIELD,
  COMPLAINT_FIELD_BYTES,
  MAX_COMPLAINT_PHOTOS,
} from '../config/complaints.js';
import {
  handleAcceptOrder,
  handleCancelOrder,
  handleConfirmChanges,
  handleCreateOrder,
  handleDeclineChanges,
  handleGetCheckout,
  handleGetOrder,
  handleGetOrderHistory,
  handleGetOrderPolicies,
  handleListOrders,
  handleProposeChanges,
  handleRejectOrder,
} from '../controllers/orderController.js';
import {
  handleListOrderInvoices,
  handleListOrderInvoicesForStaff,
} from '../controllers/invoiceController.js';
import {
  handleCreatePayment,
  handleListOrderPayments,
  handleListOrderPaymentsForStaff,
} from '../controllers/paymentController.js';
import {
  handleGetPickupPreparation,
  handleGetPickupPreparationForStaff,
  handleReadyForPickup,
  handleSavePickupPreparation,
} from '../controllers/pickupPreparationController.js';
import {
  handleGetOrderShipment,
  handleIssueReceiptCode,
} from '../controllers/shipmentController.js';
import { handleGetOrderPickupRecord } from '../controllers/pickupRecordController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole, staffRouteFor } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import {
  complaintLimiter,
  orderCreateLimiter,
  paymentCreateLimiter,
  receiptCodeLimiter,
} from '../middlewares/rateLimit.js';
import { uploadImages } from '../middlewares/upload.js';
import { validate } from '../middlewares/validate.js';
import { complaintIdValidator, createComplaintValidator } from '../validators/complaintValidator.js';
import {
  acceptOrderValidator,
  cancelOrderValidator,
  confirmChangesValidator,
  createOrderValidator,
  declineChangesValidator,
  listOrdersValidator,
  orderHistoryValidator,
  orderIdValidator,
  proposeChangesValidator,
  rejectOrderValidator,
} from '../validators/orderValidator.js';
import { shortfallChoiceValidator } from '../validators/aggregationValidator.js';
import { savePickupPreparationValidator } from '../validators/pickupPreparationValidator.js';
import { createPaymentValidator, orderPaymentsValidator } from '../validators/paymentValidator.js';
import {
  createCancellationRequestValidator,
  orderRefundsValidator,
} from '../validators/refundValidator.js';

// Orders are private (FR-40g). The reads have no role guard on purpose: a farmer whose
// verification was withdrawn still follows their orders (FR-3h, decision 19). The model queries
// return only the caller's own orders; anyone else gets 404.
const orderRoute = Router();

orderRoute.use(noStore, authenticate);

// FR-19a, FR-4d, FR-2e: only active, approved buyers order.
orderRoute.post(
  '/',
  requireRole('buyer'),
  requireActiveAccount,
  orderCreateLimiter,
  createOrderValidator,
  validate,
  handleCreateOrder,
);
orderRoute.get('/', listOrdersValidator, validate, handleListOrders);
orderRoute.get('/:id', orderIdValidator, validate, handleGetOrder);
orderRoute.get('/:id/history', orderHistoryValidator, validate, handleGetOrderHistory);
orderRoute.get('/:id/policies', orderIdValidator, validate, handleGetOrderPolicies);
// FR-18a: the order's buyer only; the model matches the buyer.
orderRoute.get('/:id/aggregation', orderIdValidator, validate, handleGetOrderAggregation);
// FR-23a to FR-23d: the order's buyer only; the model matches the buyer. Reading it starts nothing,
// so a suspended buyer may still look.
orderRoute.get('/:id/checkout', orderIdValidator, validate, handleGetCheckout);

// FR-20b, decision 15, decision 19. A `requested` order is not in progress, so agreeing to it
// needs a current, active farmer. Turning it down does not: a withdrawn or suspended farmer may
// still reject. The model matches the order's farmer in every case.
orderRoute.post(
  '/:id/accept',
  requireRole('farmer'),
  requireActiveAccount,
  acceptOrderValidator,
  validate,
  handleAcceptOrder,
);
orderRoute.post('/:id/reject', rejectOrderValidator, validate, handleRejectOrder);
orderRoute.post(
  '/:id/propose-changes',
  requireRole('farmer'),
  requireActiveAccount,
  proposeChangesValidator,
  validate,
  handleProposeChanges,
);

// FR-20d: the order's buyer answers. Confirming reserves stock, so it needs an active account.
orderRoute.post(
  '/:id/confirm-changes',
  requireActiveAccount,
  confirmChangesValidator,
  validate,
  handleConfirmChanges,
);
orderRoute.post('/:id/decline-changes', declineChangesValidator, validate, handleDeclineChanges);

// FR-22b, FR-2f: either party, before payment, whatever their account status.
orderRoute.post('/:id/cancel', cancelOrderValidator, validate, handleCancelOrder);

// FR-22b, decision 19: after payment either party asks; an administrator decides. Like any order
// in progress it continues under oversight (FR-2f), so a suspended or withdrawn party may ask.
orderRoute.post(
  '/:id/cancellation-requests',
  createCancellationRequestValidator,
  validate,
  handleCreateCancellationRequest,
);

// FR-25d: the order's buyer only; the model matches the buyer.
orderRoute.get('/:id/refunds', orderRefundsValidator, validate, handleListOrderRefunds);

// FR-18b, FR-18c: the order's buyer, after the aggregation deadline. Cancelling here costs nothing,
// so a suspended buyer may still do it, like any cancellation before payment (FR-2f).
orderRoute.post(
  '/:id/shortfall-choice',
  shortfallChoiceValidator,
  validate,
  handleShortfallChoice,
);

// FR-23a, FR-23d, FR-24c, decision 5: the order's buyer pays (the model matches the buyer). Like
// the checkout it has no active-account guard: an order already agreed continues under oversight
// (FR-36e), and paying is how it continues.
orderRoute.post(
  '/:id/payments',
  paymentCreateLimiter,
  createPaymentValidator,
  validate,
  handleCreatePayment,
);

// FR-21b, FR-24e. Reconciliation staff are served by the first route of each pair; everyone else
// goes on to the second, where only the order's buyer finds anything.
orderRoute.get(
  '/:id/payments',
  staffRouteFor('reconciliation'),
  orderPaymentsValidator,
  validate,
  handleListOrderPaymentsForStaff,
);
orderRoute.get('/:id/payments', orderPaymentsValidator, validate, handleListOrderPayments);
orderRoute.get(
  '/:id/invoices',
  staffRouteFor('reconciliation'),
  orderPaymentsValidator,
  validate,
  handleListOrderInvoicesForStaff,
);
orderRoute.get('/:id/invoices', orderPaymentsValidator, validate, handleListOrderInvoices);

// FR-31d, FR-31h, FR-32e, decision 19: the order's farmer, whatever their current role; the model
// matches the farmer, so the buyer finds nothing. Payout staff have their own query.
orderRoute.get(
  '/:id/settlement',
  staffRouteFor('payouts'),
  orderIdValidator,
  validate,
  handleGetOrderSettlementForStaff,
);
orderRoute.get('/:id/settlement', orderIdValidator, validate, handleGetOrderSettlement);

// FR-27c to FR-27e, decision 19: the order's farmer, whatever their current role or account status;
// the model matches the farmer. Operations staff read the preparation through their own query.
orderRoute.put(
  '/:id/pickup-preparation',
  savePickupPreparationValidator,
  validate,
  handleSavePickupPreparation,
);
orderRoute.get(
  '/:id/pickup-preparation',
  staffRouteFor('logistics'),
  orderIdValidator,
  validate,
  handleGetPickupPreparationForStaff,
);
orderRoute.get('/:id/pickup-preparation', orderIdValidator, validate, handleGetPickupPreparation);
orderRoute.post('/:id/ready-for-pickup', orderIdValidator, validate, handleReadyForPickup);

// FR-29d: the order's buyer only; the model matches the buyer.
orderRoute.post(
  '/:id/receipt-code',
  receiptCodeLimiter,
  orderIdValidator,
  validate,
  handleIssueReceiptCode,
);

// FR-26d, FR-29c: either party; neither sees the other's or the partner's contact details.
orderRoute.get('/:id/shipment', orderIdValidator, validate, handleGetOrderShipment);

// FR-28a to FR-28c, decision 19: either party, the farmer whatever their current role; the model
// matches the party. The operator and the handover photos stay with staff.
orderRoute.get('/:id/pickup-record', orderIdValidator, validate, handleGetOrderPickupRecord);

// FR-30b, FR-30c, FR-30g: the order's buyer only, within the inspection period; the model matches
// the buyer. Like any order in progress it continues for a suspended account (FR-2f).
orderRoute.post('/:id/accept-delivery', complaintIdValidator, validate, handleAcceptDelivery);
orderRoute.post(
  '/:id/complaints',
  complaintLimiter,
  uploadImages([{ name: COMPLAINT_EVIDENCE_FIELD, maxCount: MAX_COMPLAINT_PHOTOS }], {
    fieldSize: COMPLAINT_FIELD_BYTES,
  }),
  createComplaintValidator,
  validate,
  handleCreateComplaint,
);

export default orderRoute;
