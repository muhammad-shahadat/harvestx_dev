import { Router } from 'express';
import {
  handleCreateSettingVersion,
  handleListBusinessSettings,
  handleListSettingVersions,
} from '../controllers/businessSettingController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  createSettingVersionValidator,
  listSettingVersionsValidator,
} from '../validators/businessSettingValidator.js';

const businessSettingRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('settings')];

businessSettingRoute.get('/', guards, handleListBusinessSettings);
businessSettingRoute.get(
  '/:key/versions',
  guards,
  listSettingVersionsValidator,
  validate,
  handleListSettingVersions,
);
businessSettingRoute.post(
  '/:key/versions',
  guards,
  createSettingVersionValidator,
  validate,
  handleCreateSettingVersion,
);

export default businessSettingRoute;
