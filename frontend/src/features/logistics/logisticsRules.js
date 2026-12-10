import { ROLES } from '@/lib/constants';
import { pickName } from '@/lib/format';

export const ORDER_STAGES = ['awaiting_plan', 'awaiting_assignment'];
export const RUN_STATUSES = ['planned', 'dispatched', 'completed', 'cancelled'];
export const POOL_STATUSES = ['collecting', 'reached', 'closed'];
export const SHIPMENT_STATUSES = [
  'scheduled',
  'picked_up',
  'in_transit',
  'delivery_attempted',
  'delivered',
  'delivery_exception',
];
export const ORDER_STATUSES = [
  'requested',
  'changes_proposed',
  'awaiting_aggregation',
  'awaiting_payment',
  'confirmed',
  'completed',
  'cancellation_requested',
  'cancelled',
  'rejected',
  'expired',
];
/** Shipment states in which the goods are with the delivery partner (backend ON_THE_WAY_STATUSES). */
export const ON_THE_WAY = ['picked_up', 'in_transit', 'delivery_attempted'];

/** The value of a URL param when it is in `allowed`, else `fallback`. */
export const pick = (value, allowed, fallback = '') => (allowed.includes(value) ? value : fallback);

/**
 * Buttons a run offers, from its status and its shipments. Pure; the server decides in the end.
 * add: only a planned run. dispatch: a planned run with an order. complete: a dispatched run. cancel: only before
 * pickup, so every shipment is still `scheduled`.
 */
export function runActions(run) {
  if (!run) return { add: false, dispatch: false, complete: false, cancel: false };
  const shipments = run.shipments ?? [];
  const beforePickup = shipments.every((s) => s.status === 'scheduled');
  return {
    add: run.status === 'planned',
    dispatch: run.status === 'planned' && shipments.length > 0,
    complete: run.status === 'dispatched',
    cancel: (run.status === 'planned' || run.status === 'dispatched') && beforePickup,
  };
}

/** A shipment takes field steps only while its run has left and its order is still wanted (backend assertOnDispatchedRun). */
export const isFieldWork = (shipment) =>
  Boolean(shipment) &&
  shipment.run_status === 'dispatched' &&
  shipment.order_status === 'confirmed';

export const hasProof = (shipment) => (shipment?.receipt_proofs?.length ?? 0) > 0;

/**
 * The steps the screen offers on one shipment.
 *  pickup / failedPickup: scheduled, run dispatched.
 *  inTransit: picked up or a failed delivery attempt.
 *  failedDelivery / proof: with the partner.
 *  delivered: with the partner; `deliveredEnabled` only once a proof exists.
 *  resolve: a shipment in exception, administrators only (the server refuses everybody else).
 */
export function shipmentActions(shipment, role) {
  const none = {
    pickup: false,
    failedPickup: false,
    inTransit: false,
    failedDelivery: false,
    proof: false,
    delivered: false,
    deliveredEnabled: false,
    resolve: false,
  };
  if (!shipment) return none;
  const withPartner = isFieldWork(shipment) && ON_THE_WAY.includes(shipment.status);
  const scheduled = isFieldWork(shipment) && shipment.status === 'scheduled';
  return {
    pickup: scheduled,
    failedPickup: scheduled,
    inTransit:
      isFieldWork(shipment) && ['picked_up', 'delivery_attempted'].includes(shipment.status),
    failedDelivery: withPartner,
    proof: withPartner,
    delivered: withPartner,
    deliveredEnabled: withPartner && hasProof(shipment),
    resolve: shipment.status === 'delivery_exception' && role === ROLES.ADMIN,
  };
}

/** A pool is 'reduced' when orders left it after the threshold was met: its released kg (a string) is above zero. */
export const isReducedPool = (pool) =>
  ['reached', 'closed'].includes(pool?.status) && Number(pool?.released_kg ?? 0) > 0;

/** Pools can be closed once their threshold is reached and until they are closed (backend POOL_NOT_REACHED). */
export const canClosePool = (pool) => pool?.status === 'reached';

/** Orders to offer for a run: the paid orders waiting for a run whose crop leaves from the run's district (pickup runs). */
export function runnableOrders(orders, districtId) {
  return (orders ?? []).filter(
    (o) => !districtId || String(o.origin?.district_id) === String(districtId),
  );
}

/** The kinds of failed attempt a shipment allows: a pickup attempt before pickup, a delivery attempt after. */
export const attemptKindFor = (shipment) =>
  shipment?.status === 'scheduled' ? 'pickup' : 'delivery';

/** "Savar, Dhaka" from a row that carries `upazila_name_*` and `district_name_*` (an origin or a destination). */
export function placeText(place, lang) {
  if (!place) return '';
  return [
    pickName({ name_bn: place.upazila_name_bn, name_en: place.upazila_name_en }, lang),
    pickName({ name_bn: place.district_name_bn, name_en: place.district_name_en }, lang),
  ]
    .filter(Boolean)
    .join(', ');
}
