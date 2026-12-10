import { describe, expect, it } from 'vitest';
import {
  canLinkListing,
  canMakeOffer,
  canOrderFromOffer,
  linkableListings,
  liveOfferOn,
  requestStatus,
  waitingForListing,
} from '@/features/demand/demandRules';

const TODAY = '2026-12-09';

describe('one live offer per request', () => {
  const offers = [
    { id: 'a', demand_id: 'd1', status: 'withdrawn' },
    { id: 'b', demand_id: 'd1', status: 'active' },
    { id: 'c', demand_id: 'd2', status: 'locked' },
  ];
  it('finds my active or locked offer on the request', () => {
    expect(liveOfferOn(offers, 'd1').id).toBe('b');
    expect(liveOfferOn(offers, 'd2').id).toBe('c');
    expect(liveOfferOn(offers, 'd3')).toBeUndefined();
  });
  it('a withdrawn offer does not block a new one', () => {
    expect(liveOfferOn([offers[0]], 'd1')).toBeUndefined();
  });
  it('shows "Make an offer" only on an open request with no live offer of mine', () => {
    const open = { status: 'open', required_by: '2026-12-20' };
    expect(canMakeOffer(open, undefined, TODAY)).toBe(true);
    expect(canMakeOffer(open, offers[1], TODAY)).toBe(false);
    expect(canMakeOffer({ ...open, status: 'closed' }, undefined, TODAY)).toBe(false);
    expect(canMakeOffer({ ...open, required_by: '2026-12-01' }, undefined, TODAY)).toBe(false);
  });
});

describe('request status', () => {
  it('shows an open request past its date as expired', () => {
    expect(requestStatus({ status: 'open', required_by: '2026-12-08' }, TODAY)).toBe('expired');
    expect(requestStatus({ status: 'open', required_by: TODAY }, TODAY)).toBe('open');
    expect(requestStatus({ status: 'closed', required_by: '2026-12-01' }, TODAY)).toBe('closed');
  });
});

describe('Order button', () => {
  it('needs a linked listing', () => {
    expect(canOrderFromOffer({ status: 'locked', listing_id: 'l1' })).toBe(true);
    expect(canOrderFromOffer({ status: 'active', listing_id: 'l1' })).toBe(true);
    expect(canOrderFromOffer({ status: 'locked', listing_id: null })).toBe(false);
    expect(canOrderFromOffer({ status: 'withdrawn', listing_id: 'l1' })).toBe(false);
  });
  it('a locked offer with no listing waits for the farmer, who may link one', () => {
    const locked = { status: 'locked', listing_id: null };
    expect(waitingForListing(locked)).toBe(true);
    expect(canLinkListing(locked)).toBe(true);
    expect(canLinkListing({ status: 'locked', listing_id: 'l1' })).toBe(false);
    expect(canLinkListing({ status: 'active', listing_id: null })).toBe(false);
  });
  it('links only approved listings of the requested crop', () => {
    const listings = [
      { id: '1', status: 'live', crop_id: 3 },
      { id: '2', status: 'paused', crop_id: 3 },
      { id: '3', status: 'draft', crop_id: 3 },
      { id: '4', status: 'live', crop_id: 9 },
    ];
    expect(linkableListings(listings, 3).map((l) => l.id)).toEqual(['1', '2']);
  });
});
