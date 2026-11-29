import createHttpError from 'http-errors';
import { cropExists, districtExists } from '../models/masterDataModel.js';
import {
  findPromotionById,
  insertPromotion,
  lockPromotionById,
  PROMOTION_FIELDS,
  updatePromotion,
} from '../models/promotionModel.js';
import { compareDecimal } from '../utils/decimalText.js';
import { auditChange, changedValues } from './auditService.js';

const timeOf = (value) => (value instanceof Date ? value.getTime() : Date.parse(value));

// Rules across fields, checked on the merged promotion so that a change to one field cannot
// break another (FR-23c). The table has CHECKs too; these give field-level messages.
const checkPromotion = async (client, promotion, changes, { isNew }) => {
  const errors = [];
  const starts = timeOf(promotion.starts_at);
  const ends = timeOf(promotion.ends_at);
  if (ends <= starts) {
    errors.push({ field: 'ends_at', message: 'The end must be after the start' });
  } else if (isNew && ends <= Date.now()) {
    errors.push({ field: 'ends_at', message: 'The end must be in the future' });
  }
  if (promotion.kind === 'percent' && compareDecimal(promotion.value, '100') > 0) {
    errors.push({ field: 'value', message: 'A percent discount must be at most 100' });
  }
  if (changes.district_id != null && !(await districtExists(client, changes.district_id))) {
    errors.push({ field: 'district_id', message: 'District not found' });
  }
  if (changes.crop_id != null && !(await cropExists(client, changes.crop_id))) {
    errors.push({ field: 'crop_id', message: 'Crop not found' });
  }
  if (errors.length > 0) {
    throw createHttpError(422, 'Validation failed', { code: 'VALIDATION_FAILED', errors });
  }
};

// Runs inside the caller's transaction, with its audit entry (FR-36h).
export const createPromotion = async (client, data, actor) => {
  const promotion = {
    ...data,
    district_id: data.district_id ?? null,
    crop_id: data.crop_id ?? null,
    min_subtotal: data.min_subtotal ?? null,
    is_active: data.is_active ?? true,
    created_by: actor.actorId,
  };
  await checkPromotion(client, promotion, promotion, { isNew: true });
  const id = await insertPromotion(client, promotion);
  const created = await findPromotionById(client, id);
  await auditChange(client, actor, {
    action: 'promotion.create',
    entityType: 'promotion',
    entityId: id,
    newValues: Object.fromEntries(PROMOTION_FIELDS.map((field) => [field, created[field]])),
  });
  return created;
};

// Decision 13: an order's discount is fixed when its delivery charge is set, so a change here
// affects only orders priced later.
export const changePromotion = async (client, id, changes, actor) => {
  const before = await lockPromotionById(client, id);
  if (!before) {
    throw createHttpError(404, 'Promotion not found', { code: 'PROMOTION_NOT_FOUND' });
  }
  await checkPromotion(client, { ...before, ...changes }, changes, { isNew: false });
  await updatePromotion(client, id, changes);
  const after = await findPromotionById(client, id);
  const changed = changedValues(before, after, PROMOTION_FIELDS);
  if (changed) {
    await auditChange(client, actor, {
      action: 'promotion.update',
      entityType: 'promotion',
      entityId: id,
      ...changed,
    });
  }
  return after;
};
