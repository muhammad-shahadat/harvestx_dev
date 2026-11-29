import { Router } from 'express';
import { handleGetPolicy, handleListPolicies } from '../controllers/policyController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { validate } from '../middlewares/validate.js';
import { policyVersionValidator } from '../validators/policyValidator.js';

const policyRoute = Router();

policyRoute.get('/', authenticate, handleListPolicies);
policyRoute.get('/:kind/:version', authenticate, policyVersionValidator, validate, handleGetPolicy);

export default policyRoute;
