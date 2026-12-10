import createHttpError from 'http-errors';
import { BUSINESS_SETTINGS } from '../config/businessSettings.js';
import {
  findCurrentSetting,
  findSettingVersionById,
  insertSettingVersion,
  lockSettingKey,
} from '../models/businessSettingModel.js';
import { auditChange } from './auditService.js';

export const requireKnownSetting = (key) => {
  const rule = BUSINESS_SETTINGS.get(key);
  if (!rule) {
    throw createHttpError(404, 'Setting not found', { code: 'SETTING_NOT_FOUND' });
  }
  return rule;
};

// FR-38a, FR-38b, FR-36h. A change is a new version: old versions stay, and orders keep the
// values in their snapshot. Runs inside the caller's transaction.
export const addSettingVersion = async (client, { key, value, reason }, actor) => {
  const rule = requireKnownSetting(key);
  await lockSettingKey(client, key);
  const before = await findCurrentSetting(client, key);
  const id = await insertSettingVersion(client, {
    key,
    valueJson: rule.toJson(value),
    setBy: actor.actorId,
    reason,
  });
  const created = await findSettingVersionById(client, id);
  await auditChange(client, actor, {
    action: 'business_setting.update',
    entityType: 'business_setting',
    entityId: key,
    reason,
    oldValues: before && { version: before.version, value: before.value },
    newValues: { version: created.version, value: created.value },
  });
  return created;
};
