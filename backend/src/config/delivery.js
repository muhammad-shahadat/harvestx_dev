// FR-22d to FR-22f, FR-23f, FR-27, FR-29. Delivery runs, shipments and proof of receipt.
// Stable codes; the client words them in Bengali or English.

// The values of the shipment_status enum (FR-29a).
export const SHIPMENT_STATUSES = [
  'scheduled',
  'picked_up',
  'in_transit',
  'delivery_attempted',
  'delivered',
  'delivery_exception',
];

// delivery_runs.status.
export const RUN_STATUSES = ['planned', 'dispatched', 'completed', 'cancelled'];

// Shipment states in which the goods are with the delivery partner.
export const ON_THE_WAY_STATUSES = ['picked_up', 'in_transit', 'delivery_attempted'];

// A run is completed once none of its shipments still needs the partner.
export const SETTLED_SHIPMENT_STATUSES = ['delivered', 'delivery_exception'];

// What POST /logistics/shipments/:id/status-updates may set, and from where. `scheduled` is set by
// assigning the order to a run, and `picked_up` only by the pickup record, which holds what was
// actually collected (FR-28). Leaving `delivery_exception` is an administrator's decision.
export const STATUS_TRANSITIONS = {
  in_transit: ['picked_up', 'delivery_attempted'],
  delivery_attempted: ON_THE_WAY_STATUSES,
  delivered: ON_THE_WAY_STATUSES,
  delivery_exception: ON_THE_WAY_STATUSES,
};

export const STATUS_UPDATE_TARGETS = Object.keys(STATUS_TRANSITIONS);

// FR-29b.
export const STATUSES_NEEDING_REASON = ['delivery_attempted', 'delivery_exception'];

// delivery_attempts.kind (FR-22d, FR-22e).
export const ATTEMPT_KINDS = ['pickup', 'delivery'];

// receipt_proofs.method (FR-29d). Signature and photo proofs are a file (schema CHECK).
export const PROOF_METHODS = ['confirmation_code', 'signature', 'photo', 'recipient_confirmation'];
export const FILE_PROOF_METHODS = ['signature', 'photo'];
export const CONFIRMATION_CODE_DIGITS = 6;

// Multipart file fields.
export const EVIDENCE_FIELD = 'evidence';
export const PROOF_FIELD = 'proof';
export const DELIVERY_UPLOAD_FOLDER = 'delivery';

// FR-27c: a farmer prepares an order both sides agreed to, until the goods are collected.
export const PREPARABLE_ORDER_STATUSES = ['awaiting_aggregation', 'awaiting_payment', 'confirmed'];
export const BEFORE_PICKUP_DELIVERY_STATUSES = ['not_scheduled', 'scheduled', 'ready_for_pickup'];

export const MAX_ORDERS_PER_RUN = 50;
export const MAX_PACKAGES = 100_000;
export const PICKUP_LOCATION_MAX = 300;
export const PACKAGING_MAX = 1000;
export const PARTNER_NAME_MAX = 100;
export const VEHICLE_TYPE_MAX = 50;
export const VEHICLE_REG_MAX = 30;
export const PARTNER_NOTES_MAX = 1000;
export const SHIPMENT_REASON_MAX = 500;
export const SHIPMENT_NOTES_MAX = 1000;

export const LOGISTICS_PERMISSION = 'logistics';

// FR-28b: the operator's grade, the values of the grade enum.
export const GRADES = ['A', 'B', 'C'];
// FR-28c: handover photos sent with the pickup record (field EVIDENCE_FIELD).
export const MAX_PICKUP_PHOTOS = 3;
// How far ahead of the server clock a pickup time may be, for an operator's phone that runs fast.
export const PICKUP_CLOCK_SKEW_MS = 5 * 60 * 1000;

// FR-22c, FR-22e, FR-29a: what an administrator does with a shipment in delivery exception.
export const EXCEPTION_RESOLUTIONS = ['reschedule', 'cancel'];
// The shipment event written when the order of a shipment in exception is cancelled.
export const EXCEPTION_CANCEL_REASON = 'order_cancelled';

// FR-28e, decision 5: quantity_adjustments.buyer_decision.
export const BUYER_DECISIONS = ['approved', 'declined'];

// listing_stock_movements.reason for goods that left the farm beyond the order (FR-28e).
export const PICKUP_STOCK_REASON = 'pickup_adjustment';

// FR-22f, FR-27f, FR-37a. To the parties of the order.
export const DELIVERY_NOTIFICATIONS = {
  readyForPickup: 'order.ready_for_pickup',
  assigned: 'shipment.assigned',
  runCancelled: 'shipment.run_cancelled',
  pickupFailed: 'shipment.pickup_failed',
  in_transit: 'shipment.in_transit',
  delivery_attempted: 'shipment.delivery_attempted',
  delivered: 'shipment.delivered',
  delivery_exception: 'shipment.exception',
  picked_up: 'shipment.picked_up',
  rescheduled: 'shipment.rescheduled',
};

// FR-28d to FR-28f. To the parties of the order, except decisionNeeded, which is the buyer's.
export const ADJUSTMENT_NOTIFICATIONS = {
  recorded: 'quantity_adjustment.recorded',
  decisionNeeded: 'quantity_adjustment.decision_needed',
  approved: 'quantity_adjustment.approved',
  declined: 'quantity_adjustment.declined',
};

// To staff holding `logistics`.
export const DELIVERY_STAFF_NOTIFICATIONS = {
  readyForPickup: 'order.ready_for_pickup',
  exception: 'shipment.exception',
  // FR-28e: the extra quantity stays with the farmer; the ordered quantity may leave.
  excessDeclined: 'quantity_adjustment.declined',
  // Decision 5: the difference is paid; the shipment may leave with the extra quantity.
  excessPaid: 'quantity_adjustment.extra_paid',
};
