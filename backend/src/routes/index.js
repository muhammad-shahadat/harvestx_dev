import { Router } from 'express';
import authRoute from './authRoute.js';
import masterDataRoute from './masterDataRoute.js';
import userRoute from './userRoute.js';

// Everything mounted here is served under /api/v1.
const apiRoute = Router();

apiRoute.use('/auth', authRoute);
apiRoute.use('/users', userRoute);
apiRoute.use(masterDataRoute);

export default apiRoute;
