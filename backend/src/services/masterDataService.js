import createHttpError from 'http-errors';
import {
  deleteCropAlias,
  districtExists,
  findCropById,
  findDistrictById,
  findMarketById,
  findUnitById,
  findUpazilaById,
  insertCrop,
  insertCropAlias,
  insertMarket,
  insertUnit,
  insertUpazila,
  lockCropById,
  lockDistrictById,
  lockMarketById,
  lockUnitById,
  lockUpazilaById,
  updateCrop,
  updateDistrict,
  updateMarket,
  updateUnit,
  updateUpazila,
} from '../models/masterDataModel.js';
import { requireMatchingUpazila } from './addressService.js';
import { auditChange, changedValues } from './auditService.js';

const fieldError = (field, message) =>
  createHttpError(422, 'Validation failed', {
    code: 'VALIDATION_FAILED',
    errors: [{ field, message }],
  });

const requireDistrict = async (client, districtId) => {
  if (!(await districtExists(client, districtId))) {
    throw fieldError('district_id', 'District not found');
  }
};

// A market may name no upazila; one it names must be in the market's district.
const requireMarketUpazila = async (client, upazilaId, districtId) => {
  if (upazilaId !== null && upazilaId !== undefined) {
    await requireMatchingUpazila(client, upazilaId, districtId);
  }
};

// FR-36g. Each kind: how to create, lock, change and read a row, and which fields an audit
// entry compares.
const KINDS = {
  crop: {
    entityType: 'crop',
    notFound: 'CROP_NOT_FOUND',
    fields: ['name_bn', 'name_en', 'is_active'],
    insert: insertCrop,
    lock: lockCropById,
    update: updateCrop,
    find: findCropById,
  },
  unit: {
    entityType: 'unit',
    notFound: 'UNIT_NOT_FOUND',
    fields: ['code', 'name_bn', 'name_en', 'kg_equivalent', 'is_active'],
    insert: insertUnit,
    lock: lockUnitById,
    update: updateUnit,
    find: findUnitById,
  },
  district: {
    entityType: 'district',
    notFound: 'DISTRICT_NOT_FOUND',
    fields: ['name_bn', 'name_en'],
    lock: lockDistrictById,
    update: updateDistrict,
    find: findDistrictById,
  },
  upazila: {
    entityType: 'upazila',
    notFound: 'UPAZILA_NOT_FOUND',
    fields: ['district_id', 'name_bn', 'name_en'],
    beforeInsert: (client, data) => requireDistrict(client, data.district_id),
    insert: insertUpazila,
    lock: lockUpazilaById,
    update: updateUpazila,
    find: findUpazilaById,
  },
  market: {
    entityType: 'market',
    notFound: 'MARKET_NOT_FOUND',
    fields: ['name_bn', 'name_en', 'district_id', 'upazila_id', 'is_dhaka_reference', 'is_active'],
    beforeInsert: async (client, data) => {
      await requireDistrict(client, data.district_id);
      await requireMarketUpazila(client, data.upazila_id, data.district_id);
    },
    beforeUpdate: (client, before, changes) =>
      requireMarketUpazila(client, changes.upazila_id, before.district_id),
    insert: (client, data) =>
      insertMarket(client, {
        ...data,
        upazila_id: data.upazila_id ?? null,
        is_dhaka_reference: data.is_dhaka_reference ?? false,
      }),
    lock: lockMarketById,
    update: updateMarket,
    find: findMarketById,
  },
};

const pickFields = (row, fields) => Object.fromEntries(fields.map((field) => [field, row[field]]));

// Run inside the caller's transaction; the audit entry is written in it too (FR-36h).
export const createMasterRecord = async (client, kind, data, actor) => {
  const { entityType, fields, beforeInsert, insert, find } = KINDS[kind];
  await beforeInsert?.(client, data);
  const id = await insert(client, data);
  const created = await find(client, id);
  await auditChange(client, actor, {
    action: `${entityType}.create`,
    entityType,
    entityId: id,
    newValues: pickFields(created, fields),
  });
  return created;
};

// The row is locked first, so two changes cannot both read the same "before".
export const changeMasterRecord = async (client, kind, id, changes, actor) => {
  const { entityType, notFound, fields, beforeUpdate, lock, update, find } = KINDS[kind];
  const before = await lock(client, id);
  if (!before) {
    throw createHttpError(404, `${entityType[0].toUpperCase()}${entityType.slice(1)} not found`, {
      code: notFound,
    });
  }
  await beforeUpdate?.(client, before, changes);
  await update(client, id, changes);
  const after = await find(client, id);
  const changed = changedValues(before, after, fields);
  // Sending the current values again is not a change worth recording.
  if (changed) {
    await auditChange(client, actor, {
      action: `${entityType}.update`,
      entityType,
      entityId: id,
      ...changed,
    });
  }
  return after;
};

// FR-6a. Aliases are audited under their crop: entity_type has no alias kind.
export const addCropAlias = async (client, cropId, data, actor) => {
  if (!(await lockCropById(client, cropId))) {
    throw createHttpError(404, 'Crop not found', { code: 'CROP_NOT_FOUND' });
  }
  const alias = await insertCropAlias(client, cropId, data);
  await auditChange(client, actor, {
    action: 'crop.alias_add',
    entityType: 'crop',
    entityId: cropId,
    newValues: alias,
  });
  return alias;
};

// Decision 9: the row is deleted, so the audit entry is where the old value survives.
export const removeCropAlias = async (client, cropId, aliasId, actor) => {
  const alias = await deleteCropAlias(client, cropId, aliasId);
  if (!alias) {
    throw createHttpError(404, 'Alias not found', { code: 'ALIAS_NOT_FOUND' });
  }
  await auditChange(client, actor, {
    action: 'crop.alias_remove',
    entityType: 'crop',
    entityId: cropId,
    oldValues: alias,
  });
  return alias;
};
