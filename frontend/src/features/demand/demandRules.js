import { dhakaToday } from '@/lib/format';

/** A live offer is one the farmer can still act on or the buyer can still use: `active` or `locked`. */
export const isLiveOffer = (offer) => offer?.status === 'active' || offer?.status === 'locked';

/** The farmer's live offer on a request, or undefined. Only one is allowed at a time (the server answers 409 otherwise). */
export function liveOfferOn(offers, demandId) {
  return (offers ?? []).find((offer) => offer.demand_id === demandId && isLiveOffer(offer));
}

/** The status to show for a request: an open one whose date has passed is expired (the server's expiry job may be behind). */
export function requestStatus(request, today = dhakaToday()) {
  if (request?.status === 'open' && request.required_by < today) return 'expired';
  return request?.status;
}

export const isRequestOpen = (request, today) => requestStatus(request, today) === 'open';

/** "Make an offer": an open request and no live offer of mine on it. */
export const canMakeOffer = (request, myLiveOffer, today) => isRequestOpen(request, today) && !myLiveOffer;

/** The buyer's "Order" button needs a linked listing; without one the farmer must link it first. */
export const canOrderFromOffer = (offer) => isLiveOffer(offer) && Boolean(offer?.listing_id);

/** Waiting for the farmer: the buyer locked the offer by starting a chat, but no listing is linked yet. */
export const waitingForListing = (offer) => offer?.status === 'locked' && !offer.listing_id;

export const canEditOffer = (offer) => offer?.status === 'active';
export const canWithdrawOffer = (offer) => offer?.status === 'active' || offer?.status === 'locked';
export const canLinkListing = (offer) => offer?.status === 'locked' && !offer.listing_id;

/** Own listings that can be linked: approved (live or paused) and of the requested crop. */
export function linkableListings(listings, cropId) {
  return (listings ?? []).filter(
    (listing) => ['live', 'paused'].includes(listing.status) && String(listing.crop_id) === String(cropId),
  );
}
