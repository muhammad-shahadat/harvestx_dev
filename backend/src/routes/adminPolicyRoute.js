import { Router } from 'express';
import { handleCreatePolicy } from '../controllers/policyController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import { createPolicyValidator } from '../validators/policyValidator.js';

const adminPolicyRoute = Router();

adminPolicyRoute.post(
  '/',
  authenticate,
  requireRole('admin'),
  requirePermission('settings'),
  createPolicyValidator,
  validate,
  handleCreatePolicy,
);

export default adminPolicyRoute;
