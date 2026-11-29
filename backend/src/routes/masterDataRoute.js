import { Router } from 'express';
import {
  handleListCrops,
  handleListDistricts,
  handleListMarkets,
  handleListUnits,
  handleListUpazilas,
} from '../controllers/masterDataController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import {
  districtUpazilasValidator,
  listMarketsValidator,
  listMasterDataValidator,
} from '../validators/masterDataValidator.js';

// Mounted at the API root, so authentication is per route: unknown paths must stay 404.
const masterDataRoute = Router();

masterDataRoute.get('/districts', authenticate, handleListDistricts);
masterDataRoute.get(
  '/districts/:id/upazilas',
  authenticate,
  districtUpazilasValidator,
  validate,
  handleListUpazilas,
);
masterDataRoute.get('/crops', authenticate, listMasterDataValidator, validate, handleListCrops);
masterDataRoute.get('/units', authenticate, listMasterDataValidator, validate, handleListUnits);
masterDataRoute.get('/markets', authenticate, listMarketsValidator, validate, handleListMarkets);

export default masterDataRoute;
