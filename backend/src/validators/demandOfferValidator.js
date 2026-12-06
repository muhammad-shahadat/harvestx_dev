import { body } from 'express-validator';
import { DEMAND_NOTE_MAX } from '../config/demand.js';
import { QUANTITY_MAX } from '../config/orders.js';
import { MONEY_MAX } from '../utils/decimalText.js';
import {
  atLeastOneOf,
  bodyUnitId,
  calendarDate,
  clearableLongText,
  decimalText,
  paramUuid,
} from './commonFields.js';

const quantity = (chain) =>
  decimalText(chain, 'Quantity', { scale: 3, min: '0.001', max: QUANTITY_MAX });

const price = (chain) =>
  decimalText(chain, 'Price per unit', { scale: 2, min: '0.01', max: MONEY_MAX });

const listingId = (chain) => chain.isUUID().withMessage('Listing id has the wrong format');

const note = () => clearableLongText('note', 'Note', DEMAND_NOTE_MAX);

// FR-41c.
export const createOfferValidator = [
  paramUuid(),
  quantity(body('quantity')),
  bodyUnitId(),
  price(body('price_per_unit')),
  calendarDate(body('available_on'), 'Available date'),
  listingId(body('listing_id').optional({ values: 'null' })),
  note(),
];

// Left out keeps the value; null clears the listing or the note.
export const editOfferValidator = [
  paramUuid(),
  atLeastOneOf(['quantity', 'unit_id', 'price_per_unit', 'available_on', 'listing_id', 'note']),
  quantity(body('quantity').optional()),
  bodyUnitId(body('unit_id').optional()),
  price(body('price_per_unit').optional()),
  calendarDate(body('available_on').optional(), 'Available date'),
  // Not optional({ values: 'null' }): matchedData must keep a null, which unlinks the listing.
  listingId(body('listing_id').if((value) => value !== null).optional()),
  note(),
];

export const offerIdValidator = [paramUuid()];

export const linkOfferListingValidator = [paramUuid(), listingId(body('listing_id'))];
