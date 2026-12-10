import { unitOf } from '@/features/browse/listingFields';

export const ORDER_POLICY_KINDS = ['cancellation', 'adjustment', 'settlement'];

/** Where an order starts: an offer, a chat, or the listing page. The URL names one of them. */
export function orderSource(params) {
  const offer = params.get('offer');
  const conversation = params.get('conversation');
  const listing = params.get('listing');
  if (offer) return { kind: 'offer', offerId: offer, conversationId: null, listingId: listing };
  if (conversation)
    return { kind: 'chat', offerId: null, conversationId: conversation, listingId: listing };
  if (listing) return { kind: 'listing', offerId: null, conversationId: null, listingId: listing };
  return { kind: null, offerId: null, conversationId: null, listingId: null };
}

/**
 * The listing terms the form needs, from `GET /listings/:id` (kind 'listing') or an order draft (kinds 'chat', 'offer').
 * The drafts name the listing `listing_id`; the page names it `id`. `quantity` and `proposed_price` are the prefill
 * (null for a chat, the offer converted to the listing's unit for an offer).
 */
export function termsFrom(kind, data) {
  const unit = unitOf(data);
  return {
    listing_id: kind === 'listing' ? data.id : data.listing_id,
    crop_name_bn: data.crop_name_bn,
    crop_name_en: data.crop_name_en,
    unit: unit.name_bn || unit.name_en ? unit : data.unit_code,
    asking_price: data.asking_price ?? null,
    available_quantity: data.available_quantity,
    min_purchase_quantity: data.min_purchase_quantity,
    availability_date: data.availability_date,
    quantity: kind === 'listing' ? null : (data.quantity ?? null),
    proposed_price: kind === 'listing' ? null : (data.proposed_price ?? null),
    offer: kind === 'offer' ? data.offer : null,
  };
}

/** Policies are published when the server lists a current version of every kind. */
export function policiesPublished(items) {
  return ORDER_POLICY_KINDS.every((kind) => items.some((policy) => policy.kind === kind));
}

// What each refusal of POST /orders means for the form: the field it belongs to and the text key.
export const ORDER_FIELD_ERRORS = {
  QUANTITY_BELOW_MINIMUM: { field: 'quantity', key: 'orders.errors.belowMinimum' },
  QUANTITY_ABOVE_STOCK: { field: 'quantity', key: 'orders.errors.aboveStock' },
  QUANTITY_REQUIRED: { field: 'quantity', key: 'validation.required' },
  ORDER_TOO_LARGE: { field: 'quantity', key: 'orders.errors.tooLarge' },
  PROPOSED_PRICE_REQUIRED: { field: 'proposed_price', key: 'validation.required' },
  DELIVERY_DATE_TOO_EARLY: { field: 'requested_delivery_date', key: 'orders.errors.dateTooEarly' },
  ADDRESS_NOT_FOR_DELIVERY: { field: 'address_id', key: 'orders.errors.addressNotForDelivery' },
  ADDRESS_NOT_FOUND: { field: 'address_id', key: 'orders.errors.addressGone' },
};
