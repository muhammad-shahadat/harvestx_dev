import { Router } from 'express';
import authRoute from './authRoute.js';

// Everything mounted here is served under /api/v1.
const apiRoute = Router();

apiRoute.use('/auth', authRoute);

export default apiRoute;
