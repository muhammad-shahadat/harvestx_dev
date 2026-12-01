import { Router } from 'express';
import adminApplicationRoute from './adminApplicationRoute.js';
import adminMasterDataRoute from './adminMasterDataRoute.js';
import adminPolicyRoute from './adminPolicyRoute.js';
import adminUserRoute from './adminUserRoute.js';
import applicationRoute from './applicationRoute.js';
import auditRoute from './auditRoute.js';
import authRoute from './authRoute.js';
import businessSettingRoute from './businessSettingRoute.js';
import farmerListingRoute from './farmerListingRoute.js';
import listingRoute from './listingRoute.js';
import masterDataRoute from './masterDataRoute.js';
import notificationRoute from './notificationRoute.js';
import policyRoute from './policyRoute.js';
import promotionRoute from './promotionRoute.js';
import staffRoute from './staffRoute.js';
import userRoute from './userRoute.js';

// Everything mounted here is served under /api/v1.
const apiRoute = Router();

apiRoute.use('/auth', authRoute);
apiRoute.use('/users', userRoute);
apiRoute.use('/notifications', notificationRoute);
apiRoute.use('/applications', applicationRoute);
apiRoute.use('/policies', policyRoute);
apiRoute.use('/listings', listingRoute);
apiRoute.use('/farmers/me/listings', farmerListingRoute);
apiRoute.use('/admin/applications', adminApplicationRoute);
apiRoute.use('/admin/users', adminUserRoute);
apiRoute.use('/admin/staff', staffRoute);
apiRoute.use('/admin/audit-entries', auditRoute);
apiRoute.use('/admin/business-settings', businessSettingRoute);
apiRoute.use('/admin/policies', adminPolicyRoute);
apiRoute.use('/admin/promotions', promotionRoute);
apiRoute.use('/admin', adminMasterDataRoute);
apiRoute.use(masterDataRoute);

export default apiRoute;
