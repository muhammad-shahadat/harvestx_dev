// FR-19, FR-20a, FR-21, FR-22a, FR-26b. Every function runs inside the caller's transaction and
// takes the acting user's id from req.user.
import createHttpError from 'http-errors';
import {
  ORDER_REQUESTED_NOTIFICATION,
  ORDER_SETTING_KEYS,
  POLICY_KINDS,
} from '../config/orders.js';
import { findAddressById } from '../models/addressModel.js';
import { findConversationById } from '../models/conversationModel.js';
import { lockOfferForBuyer, markOfferLocked } from '../models/demandOfferModel.js';
import { findLiveListingForOrder } from '../models/listingBrowseModel.js';
import { insertMaskingEvent } from '../models/maskingEventModel.js';
import {
  findAdminOrderById,
  findPartyOrderById,
  findPartyOrderPolicyVersions,
  insertOrder,
  isDeliveryDateAllowed,
  linkFirstSnapshot,
} from '../models/orderModel.js';
import { findSnapshotsForAdmin, insertFirstSnapshot } from '../models/orderSnapshotModel.js';
import { findHistoryForAdmin, insertStatusChange } from '../models/orderStatusHistoryModel.js';
import { findCurrentPolicies, findPoliciesByVersions } from '../models/policyModel.js';
import { findBuyerProfile } from '../models/profileModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { maskText } from '../utils/mask.js';
import { checkRoute, routeErrors } from './deliveryCoverageService.js';
import {
  listingNotAvailable,
  offerInListingUnit,
  offerListingRequired,
  offerNotFound,
} from './demandOfferService.js';
import { notifyUser } from './notificationService.js';

const orderNotFound = () =>
  createHttpError(404, 'Order not found', { code: 'ORDER_NOT_FOUND' });

const listingNotFound = () =>
  createHttpError(404, 'Listing not found', { code: 'LISTING_NOT_FOUND' });

const refuse = (code, message, field) =>
  createHttpError(422, message, { code, errors: [{ field, message }] });

// Archived addresses and other users' addresses look the same: not found (FR-40g).
const findDeliveryAddress = async (client, buyerId, addressId) => {
  const address = await findAddressById(client, buyerId, addressId);
  if (!address) {
    throw createHttpError(404, 'Address not found', { code: 'ADDRESS_NOT_FOUND' });
  }
  if (address.purpose === 'pickup') {
    throw refuse('ADDRESS_NOT_FOR_DELIVERY', 'This address is for pickup only', 'address_id');
  }
  return address;
};

const placeOf = (row) => ({
  district_id: row.district_id,
  district_name_bn: row.district_name_bn,
  district_name_en: row.district_name_en,
  upazila_id: row.upazila_id,
  upazila_name_bn: row.upazila_name_bn,
  upazila_name_en: row.upazila_name_en,
});

// FR-26b: the buyer is told before ordering whether the listing can reach this address.
export const checkDelivery = async (client, buyerId, listingId, addressId) => {
  const listing = await findLiveListingForOrder(client, listingId);
  if (!listing) {
    throw listingNotFound();
  }
  const address = await findDeliveryAddress(client, buyerId, addressId);
  return {
    listing_id: listing.id,
    address_id: address.id,
    ...(await checkRoute(client, listing, address)),
    origin: placeOf(listing),
    destination: placeOf(address),
  };
};

// FR-19b, FR-41e: the offer is locked until COMMIT, so the farmer cannot change or withdraw it
// while it is being ordered. Only the buyer of its request finds it.
const lockOrderedOffer = async (client, buyerId, offerId) => {
  const offer = await lockOfferForBuyer(client, buyerId, offerId);
  if (!offer) {
    throw offerNotFound();
  }
  return offer;
};

// FR-19b, FR-13g: a chat order must be about the chat's listing (or its offer's listing).
const chatSource = async (client, buyerId, listingId, conversationId) => {
  const conversation = await findConversationById(client, buyerId, conversationId);
  // The farmer of a thread places no orders from it, so for them it does not exist.
  if (!conversation || conversation.my_role !== 'buyer') {
    throw createHttpError(404, 'Conversation not found', { code: 'CONVERSATION_NOT_FOUND' });
  }
  // Also refuses a chat whose offer an administrator removed (FR-41i).
  const offer = conversation.offer_id
    ? await lockOrderedOffer(client, buyerId, conversation.offer_id)
    : null;
  if ((conversation.listing_id ?? offer?.listing_id ?? null) !== listingId) {
    throw refuse(
      'CONVERSATION_LISTING_MISMATCH',
      'This chat is about a different listing',
      'conversation_id',
    );
  }
  return { source: 'chat', conversationId, offerId: conversation.offer_id };
};

// FR-19b, FR-41e: the offer's own linked listing, with the offered terms in that listing's unit
// (decision 12). A closed or expired request does not stop this (FR-41g).
const fromOffer = async (client, buyerId, offerId, listingId) => {
  const offer = await lockOrderedOffer(client, buyerId, offerId);
  if (!offer.listing_id) {
    throw offerListingRequired();
  }
  if (listingId && listingId !== offer.listing_id) {
    throw refuse('OFFER_LISTING_MISMATCH', 'This offer is for a different listing', 'listing_id');
  }
  const listing = await findLiveListingForOrder(client, offer.listing_id);
  if (!listing || listing.farmer_id !== offer.farmer_id) {
    throw listingNotAvailable();
  }
  return {
    listing,
    source: { source: 'offer', conversationId: null, offerId },
    offered: await offerInListingUnit(client, buyerId, offerId, listing.unit_id),
  };
};

// Where the order comes from, which listing it is for, and the terms an offer proposes.
const resolveSource = async (client, buyerId, data) => {
  if (data.offer_id) {
    return fromOffer(client, buyerId, data.offer_id, data.listing_id ?? null);
  }
  const listing = await findLiveListingForOrder(client, data.listing_id);
  if (!listing) {
    throw listingNotFound();
  }
  const source = data.conversation_id
    ? await chatSource(client, buyerId, listing.id, data.conversation_id)
    : { source: 'listing', conversationId: null, offerId: null };
  return { listing, source, offered: null };
};

// FR-20a: stock and minimum quantity, compared as decimal text.
const checkQuantity = (listing, quantity) => {
  if (compareDecimal(quantity, listing.min_purchase_quantity) < 0) {
    throw refuse(
      'QUANTITY_BELOW_MINIMUM',
      `The minimum order is ${listing.min_purchase_quantity} ${listing.unit_code}`,
      'quantity',
    );
  }
  if (compareDecimal(quantity, listing.available_quantity) > 0) {
    throw refuse(
      'QUANTITY_ABOVE_STOCK',
      `Only ${listing.available_quantity} ${listing.unit_code} is available`,
      'quantity',
    );
  }
};

// FR-22a: the snapshot names the policies in force, so they must exist before anyone can order.
const currentPolicyVersions = async (client) => {
  const current = new Map(
    (await findCurrentPolicies(client)).map((policy) => [policy.kind, policy.version]),
  );
  if (!POLICY_KINDS.every((kind) => current.has(kind))) {
    throw createHttpError(409, 'Orders open once the order policies are published', {
      code: 'POLICIES_NOT_PUBLISHED',
    });
  }
  return Object.fromEntries(POLICY_KINDS.map((kind) => [kind, current.get(kind)]));
};

// FR-19, FR-20a, FR-21a, FR-26b, FR-14c. No stock is reserved until the farmer accepts (FR-20e).
export const createOrder = async (client, buyerId, data) => {
  if (!(await findBuyerProfile(client, buyerId))) {
    throw createHttpError(403, 'Only approved buyers can place orders', {
      code: 'BUYER_PROFILE_REQUIRED',
    });
  }
  const { listing, source, offered } = await resolveSource(client, buyerId, data);
  const address = await findDeliveryAddress(client, buyerId, data.address_id);

  // Left out only with an offer, and null when the converted figure fits no order.
  const quantity = data.quantity ?? offered?.quantity;
  if (!quantity) {
    throw refuse('QUANTITY_REQUIRED', 'Enter the quantity', 'quantity');
  }
  checkQuantity(listing, quantity);
  // FR-19d: the asking price is the default proposal; from an offer it is the offered price.
  const unitPrice = data.proposed_price ?? (offered ? offered.price_per_unit : listing.asking_price);
  if (unitPrice === null || unitPrice === undefined) {
    throw refuse(
      'PROPOSED_PRICE_REQUIRED',
      'This listing has no asking price; propose a price',
      'proposed_price',
    );
  }
  if (!(await isDeliveryDateAllowed(client, data.requested_delivery_date, listing.availability_date))) {
    throw refuse(
      'DELIVERY_DATE_TOO_EARLY',
      `The delivery date cannot be before today or before ${listing.availability_date}`,
      'requested_delivery_date',
    );
  }
  const route = await checkRoute(client, listing, address);
  if (!route.supported) {
    throw createHttpError(422, 'Delivery is not offered for this route', {
      code: 'ROUTE_NOT_SUPPORTED',
      errors: routeErrors(route.reasons),
    });
  }
  const policies = await currentPolicyVersions(client);

  // Masked before it is stored; the raw note is never written anywhere (FR-14c).
  const masked = data.note ? maskText(data.note) : { text: null, kinds: [] };
  const order = await insertOrder(client, {
    buyerId,
    farmerId: listing.farmer_id,
    listingId: listing.id,
    ...source,
    buyerNote: masked.text,
  });
  const snapshotId = await insertFirstSnapshot(client, {
    orderId: order.id,
    listing,
    quantity,
    unitPrice,
    deliveryAddress: {
      address_id: address.id,
      label: address.label,
      ...placeOf(address),
      address_line: address.address_line,
      landmark: address.landmark,
    },
    requestedDeliveryDate: data.requested_delivery_date,
    policies,
    settingKeys: ORDER_SETTING_KEYS,
    createdBy: buyerId,
  });
  if (!snapshotId) {
    throw refuse('ORDER_TOO_LARGE', 'The order total is too large', 'quantity');
  }
  await linkFirstSnapshot(client, buyerId, order.id, snapshotId);
  // FR-41c, FR-41e: ordering locks the offer, as starting a chat does.
  if (source.offerId) {
    await markOfferLocked(client, source.offerId);
  }
  await insertStatusChange(client, {
    orderId: order.id,
    kind: 'order',
    to: 'requested',
    actorType: 'user',
    actorId: buyerId,
  });
  if (masked.kinds.length > 0) {
    await insertMaskingEvent(client, {
      userId: buyerId,
      context: 'order_note',
      sourceId: order.id,
      kinds: masked.kinds,
    });
  }
  await notifyUser(client, {
    userId: listing.farmer_id,
    type: ORDER_REQUESTED_NOTIFICATION,
    params: { order_id: order.id, order_number: order.order_number },
    entityType: 'order',
    entityId: order.id,
  });

  return { order: await getOrder(client, buyerId, order.id), wasMasked: masked.kinds.length > 0 };
};

const pick = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]));

// Fields only one side sees (FR-26d, FR-1f). The farmer is told where the crop goes, not the
// buyer's street, and nothing of what the buyer pays beyond the agreed price. The buyer is not
// shown the farmer's commission.
const BUYER_ONLY = ['platform_charge', 'delivery_charge', 'discount', 'total_payable'];
const FARMER_ONLY = ['commission_rate'];

const PLACE_FIELDS = [
  'district_id',
  'district_name_bn',
  'district_name_en',
  'upazila_id',
  'upazila_name_bn',
  'upazila_name_en',
];

const withoutFields = (row, fields) =>
  Object.fromEntries(Object.entries(row).filter(([key]) => !fields.includes(key)));

export const presentOrderSummary = (row) =>
  withoutFields(row, row.my_role === 'buyer' ? FARMER_ONLY : BUYER_ONLY);

export const presentOrder = (row) => {
  const {
    has_delivery_plan: hasPlan,
    pickup_window_start,
    pickup_window_end,
    delivery_window_start,
    delivery_window_end,
    delivery_plan_set_at,
    change_id: changeId,
    change_quantity,
    change_unit_price,
    change_delivery_date,
    change_deadline_at,
    change_created_at,
    cancellation_policy_version,
    adjustment_policy_version,
    settlement_policy_version,
    delivery_address: deliveryAddress,
    ...order
  } = presentOrderSummary(row);
  const isBuyer = row.my_role === 'buyer';
  const windows = isBuyer
    ? { delivery_window_start, delivery_window_end }
    : { pickup_window_start, pickup_window_end };
  return {
    ...order,
    delivery_address: isBuyer ? deliveryAddress : pick(deliveryAddress, PLACE_FIELDS),
    delivery_plan: hasPlan ? { ...windows, set_at: delivery_plan_set_at } : null,
    pending_change: changeId
      ? {
          id: changeId,
          quantity: change_quantity,
          unit_price: change_unit_price,
          delivery_date: change_delivery_date,
          deadline_at: change_deadline_at,
          created_at: change_created_at,
        }
      : null,
    policy_versions: {
      cancellation: cancellation_policy_version,
      adjustment: adjustment_policy_version,
      settlement: settlement_policy_version,
    },
  };
};

export const getOrder = async (client, userId, orderId) => {
  const row = await findPartyOrderById(client, userId, orderId);
  if (!row) {
    throw orderNotFound();
  }
  return presentOrder(row);
};

// FR-2f, FR-36e: staff see the whole order, every snapshot and the full timeline.
export const getOrderForStaff = async (client, orderId) => {
  const row = await findAdminOrderById(client, orderId);
  if (!row) {
    throw orderNotFound();
  }
  const {
    has_delivery_plan: hasPlan,
    plan_delivery_charge,
    pickup_window_start,
    pickup_window_end,
    delivery_window_start,
    delivery_window_end,
    delivery_plan_set_by,
    delivery_plan_set_at,
    change_id: changeId,
    change_quantity,
    change_unit_price,
    change_delivery_date,
    change_deadline_at,
    change_created_at,
    ...order
  } = row;
  return {
    ...order,
    delivery_plan: hasPlan
      ? {
          delivery_charge: plan_delivery_charge,
          pickup_window_start,
          pickup_window_end,
          delivery_window_start,
          delivery_window_end,
          set_by: delivery_plan_set_by,
          set_at: delivery_plan_set_at,
        }
      : null,
    pending_change: changeId
      ? {
          id: changeId,
          quantity: change_quantity,
          unit_price: change_unit_price,
          delivery_date: change_delivery_date,
          deadline_at: change_deadline_at,
          created_at: change_created_at,
        }
      : null,
    snapshots: await findSnapshotsForAdmin(client, orderId),
    history: await findHistoryForAdmin(client, orderId),
  };
};

// FR-22a: the texts this order was placed under, in both languages.
export const getOrderPolicies = async (client, userId, orderId) => {
  const versions = await findPartyOrderPolicyVersions(client, userId, orderId);
  if (!versions) {
    throw orderNotFound();
  }
  const wanted = POLICY_KINDS.map((kind) => ({
    kind,
    version: versions[`${kind}_policy_version`],
  })).filter((item) => item.version !== null);
  const found = new Map(
    (await findPoliciesByVersions(client, wanted)).map(({ kind, ...policy }) => [kind, policy]),
  );
  return Object.fromEntries(POLICY_KINDS.map((kind) => [kind, found.get(kind) ?? null]));
};
