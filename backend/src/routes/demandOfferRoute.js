import { Router } from 'express';
import {
  handleEditOffer,
  handleGetOffer,
  handleGetOfferOrderDraft,
  handleLinkOfferListing,
  handleWithdrawOffer,
} from '../controllers/demandOfferController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireActiveAccount, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';
import { validate } from '../middlewares/validate.js';
import {
  editOfferValidator,
  linkOfferListingValidator,
  offerIdValidator,
} from '../validators/demandOfferValidator.js';

// FR-41f: an offer is seen by its farmer and the request's buyer. The model queries match them;
// anyone else gets 404.
const demandOfferRoute = Router();

demandOfferRoute.use(noStore, authenticate);

demandOfferRoute.get('/:id', offerIdValidator, validate, handleGetOffer);
demandOfferRoute.patch(
  '/:id',
  requireRole('farmer'),
  requireActiveAccount,
  editOfferValidator,
  validate,
  handleEditOffer,
);
// Withdrawing takes nothing new on, so a suspended or former farmer may still do it.
demandOfferRoute.post('/:id/withdraw', offerIdValidator, validate, handleWithdrawOffer);
demandOfferRoute.put(
  '/:id/listing',
  requireRole('farmer'),
  requireActiveAccount,
  linkOfferListingValidator,
  validate,
  handleLinkOfferListing,
);
// FR-41e: the request's buyer only; the model matches the buyer.
demandOfferRoute.get('/:id/order-draft', offerIdValidator, validate, handleGetOfferOrderDraft);

export default demandOfferRoute;
