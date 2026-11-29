import { Router } from 'express';
import {
  handleCreatePromotion,
  handleListPromotions,
  handleUpdatePromotion,
} from '../controllers/promotionController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  createPromotionValidator,
  listPromotionsValidator,
  updatePromotionValidator,
} from '../validators/promotionValidator.js';

const promotionRoute = Router();
const guards = [authenticate, requireRole('admin'), requirePermission('settings')];

promotionRoute.get('/', guards, listPromotionsValidator, validate, handleListPromotions);
promotionRoute.post('/', guards, createPromotionValidator, validate, handleCreatePromotion);
promotionRoute.patch('/:id', guards, updatePromotionValidator, validate, handleUpdatePromotion);

export default promotionRoute;
