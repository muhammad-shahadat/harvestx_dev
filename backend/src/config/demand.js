// FR-41.
export const DEMAND_NOTE_MAX = 1000;

// masking_events.context for the notes of a request and of an offer (FR-14e).
export const DEMAND_MASKING_CONTEXT = 'demand';
export const OFFER_MASKING_CONTEXT = 'offer';

// FR-37a. Stable type codes; the client words them in Bengali or English.
export const DEMAND_NOTIFICATIONS = {
  offerReceived: 'demand_offer.received',
  offerUpdated: 'demand_offer.updated',
  offerWithdrawn: 'demand_offer.withdrawn',
  offerListingLinked: 'demand_offer.listing_linked',
  offerRemoved: 'demand_offer.removed',
  requestRemoved: 'demand_request.removed',
};
