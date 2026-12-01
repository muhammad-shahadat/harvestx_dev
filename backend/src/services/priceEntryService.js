// FR-34. Each function runs inside the caller's transaction, with its audit entry (FR-36h).
import createHttpError from 'http-errors';
import { isActiveCrop, isActiveMarket, isActiveUnit } from '../models/masterDataModel.js';
import {
  findPriceEntryById,
  fitsPricePerKg,
  insertPriceEntry,
  insertPriceEntryRevision,
  isPastOrToday,
  lockPriceEntryById,
  markPriceEntryExpired,
  PRICE_ENTRY_FIELDS,
  updatePriceEntry,
} from '../models/priceEntryModel.js';
import { auditChange, changedValues } from './auditService.js';

const REFERENCES = [
  ['crop_id', isActiveCrop, 'This crop is not available'],
  ['market_id', isActiveMarket, 'This market is not available'],
  ['unit_id', isActiveUnit, 'This unit is not available'],
];

export const priceEntryNotFound = () =>
  createHttpError(404, 'Price entry not found', { code: 'PRICE_ENTRY_NOT_FOUND' });

// `before` is null for a new entry. An old entry may keep a crop, market or unit that has since
// been deactivated; only a newly chosen one must be active.
const checkEntry = async (client, entry, before) => {
  const errors = [];
  for (const [field, isActive, message] of REFERENCES) {
    if (entry[field] !== before?.[field] && !(await isActive(client, entry[field]))) {
      errors.push({ field, message });
    }
  }
  if (!(await isPastOrToday(client, entry.observed_on))) {
    errors.push({ field: 'observed_on', message: 'The observation date cannot be in the future' });
  }
  const unitUsable = !errors.some((error) => error.field === 'unit_id');
  if (unitUsable && !(await fitsPricePerKg(client, entry.price, entry.unit_id))) {
    errors.push({ field: 'price', message: 'This price is out of range for the unit' });
  }
  if (errors.length > 0) {
    throw createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });
  }
};

const valuesOf = (entry) =>
  Object.fromEntries(PRICE_ENTRY_FIELDS.map((field) => [field, entry[field]]));

// FR-34a, FR-42e.
export const createPriceEntry = async (client, data, actor) => {
  await checkEntry(client, data, null);
  const id = await insertPriceEntry(client, data, actor.actorId);
  const created = await findPriceEntryById(client, id);
  await auditChange(client, actor, {
    action: 'price_entry.create',
    entityType: 'price_entry',
    entityId: id,
    newValues: valuesOf(created),
  });
  return created;
};

// FR-34b: the earlier values are kept. A correction never revives an expired entry.
export const correctPriceEntry = async (client, id, { reason, ...changes }, actor) => {
  const before = await lockPriceEntryById(client, id);
  if (!before) {
    throw priceEntryNotFound();
  }
  await checkEntry(client, { ...before, ...changes }, before);
  await updatePriceEntry(client, id, changes);
  const after = await findPriceEntryById(client, id);
  const changed = changedValues(before, after, PRICE_ENTRY_FIELDS);
  if (changed) {
    await insertPriceEntryRevision(client, {
      entryId: before.id,
      ...changed,
      changedBy: actor.actorId,
      reason,
    });
    await auditChange(client, actor, {
      action: 'price_entry.update',
      entityType: 'price_entry',
      entityId: before.id,
      reason,
      ...changed,
    });
  }
  return after;
};

// FR-34c.
export const expirePriceEntry = async (client, id, reason, actor) => {
  const before = await lockPriceEntryById(client, id);
  if (!before) {
    throw priceEntryNotFound();
  }
  if (before.is_expired) {
    throw createHttpError(409, 'This entry has already expired', {
      code: 'PRICE_ALREADY_EXPIRED',
    });
  }
  await markPriceEntryExpired(client, before.id);
  await auditChange(client, actor, {
    action: 'price_entry.expire',
    entityType: 'price_entry',
    entityId: before.id,
    reason,
    oldValues: { is_expired: false },
    newValues: { is_expired: true },
  });
  return findPriceEntryById(client, before.id);
};
