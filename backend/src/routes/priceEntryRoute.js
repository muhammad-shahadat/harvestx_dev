import { Router } from 'express';
import {
  handleCorrectPriceEntry,
  handleCreatePriceEntry,
  handleExpirePriceEntry,
  handleListPriceEntries,
  handleListPriceEntryRevisions,
} from '../controllers/priceEntryController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  correctPriceEntryValidator,
  createPriceEntryValidator,
  expirePriceEntryValidator,
  listPriceEntriesValidator,
  priceEntryRevisionsValidator,
} from '../validators/priceEntryValidator.js';

const priceEntryRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('price_entries')];

priceEntryRoute.get('/', guards, listPriceEntriesValidator, validate, handleListPriceEntries);
priceEntryRoute.post('/', guards, createPriceEntryValidator, validate, handleCreatePriceEntry);
priceEntryRoute.get(
  '/:id/revisions',
  guards,
  priceEntryRevisionsValidator,
  validate,
  handleListPriceEntryRevisions,
);
priceEntryRoute.patch('/:id', guards, correctPriceEntryValidator, validate, handleCorrectPriceEntry);
priceEntryRoute.post(
  '/:id/expire',
  guards,
  expirePriceEntryValidator,
  validate,
  handleExpirePriceEntry,
);

export default priceEntryRoute;
