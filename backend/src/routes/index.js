import { Router } from 'express';
import adminUserRoute from './adminUserRoute.js';
import auditRoute from './auditRoute.js';
import authRoute from './authRoute.js';
import masterDataRoute from './masterDataRoute.js';
import notificationRoute from './notificationRoute.js';
import staffRoute from './staffRoute.js';
import userRoute from './userRoute.js';

// Everything mounted here is served under /api/v1.
const apiRoute = Router();

apiRoute.use('/auth', authRoute);
apiRoute.use('/users', userRoute);
apiRoute.use('/notifications', notificationRoute);
apiRoute.use('/admin/users', adminUserRoute);
apiRoute.use('/admin/staff', staffRoute);
apiRoute.use('/admin/audit-entries', auditRoute);
apiRoute.use(masterDataRoute);

export default apiRoute;
