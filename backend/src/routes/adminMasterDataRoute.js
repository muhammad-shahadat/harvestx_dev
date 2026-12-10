import { Router } from 'express';
import {
  handleCreateCrop,
  handleCreateCropAlias,
  handleCreateMarket,
  handleCreateUnit,
  handleCreateUpazila,
  handleDeleteCropAlias,
  handleUpdateCrop,
  handleUpdateDistrict,
  handleUpdateMarket,
  handleUpdateUnit,
  handleUpdateUpazila,
} from '../controllers/adminMasterDataController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  createCropAliasValidator,
  createCropValidator,
  createMarketValidator,
  createUnitValidator,
  createUpazilaValidator,
  cropAliasIdValidator,
  updateCropValidator,
  updateDistrictValidator,
  updateMarketValidator,
  updateUnitValidator,
  updateUpazilaValidator,
} from '../validators/adminMasterDataValidator.js';

// Mounted at /admin beside other admin routers, so guards are per route: a router-level
// middleware here would also run for their paths.
const adminMasterDataRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('master_data')];
const route = (validator, handler) => [guards, validator, validate, handler];

adminMasterDataRoute.post('/crops', route(createCropValidator, handleCreateCrop));
adminMasterDataRoute.patch('/crops/:id', route(updateCropValidator, handleUpdateCrop));
adminMasterDataRoute.post(
  '/crops/:id/aliases',
  route(createCropAliasValidator, handleCreateCropAlias),
);
adminMasterDataRoute.delete(
  '/crops/:id/aliases/:alias_id',
  route(cropAliasIdValidator, handleDeleteCropAlias),
);
adminMasterDataRoute.post('/units', route(createUnitValidator, handleCreateUnit));
adminMasterDataRoute.patch('/units/:id', route(updateUnitValidator, handleUpdateUnit));
adminMasterDataRoute.patch('/districts/:id', route(updateDistrictValidator, handleUpdateDistrict));
adminMasterDataRoute.post('/upazilas', route(createUpazilaValidator, handleCreateUpazila));
adminMasterDataRoute.patch('/upazilas/:id', route(updateUpazilaValidator, handleUpdateUpazila));
adminMasterDataRoute.post('/markets', route(createMarketValidator, handleCreateMarket));
adminMasterDataRoute.patch('/markets/:id', route(updateMarketValidator, handleUpdateMarket));

export default adminMasterDataRoute;
