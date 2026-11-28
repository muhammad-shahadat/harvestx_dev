import { Router } from 'express';
import { handleHealth, handleReady } from '../controllers/healthController.js';

const healthRoute = Router();

healthRoute.get('/health', handleHealth);
healthRoute.get('/ready', handleReady);

export default healthRoute;
