import { Router } from 'express';
import {
  handleAdminDashboard,
  handleBuyerDashboard,
  handleFarmerDashboard,
  handleGeneralDashboard,
  handleLogisticsDashboard,
} from '../controllers/dashboardController.js';
import { LOGISTICS_PERMISSION } from '../config/delivery.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requirePermission, requireRole } from '../middlewares/authorize.js';
import { noStore } from '../middlewares/noStore.js';

// FR-35a to FR-35e.
const dashboardRoute = Router();

dashboardRoute.use(noStore, authenticate);

dashboardRoute.get('/farmer', requireRole('farmer'), handleFarmerDashboard);
dashboardRoute.get('/buyer', requireRole('buyer'), handleBuyerDashboard);
dashboardRoute.get('/admin', requireRole('admin'), handleAdminDashboard);
dashboardRoute.get('/logistics', requirePermission(LOGISTICS_PERMISSION), handleLogisticsDashboard);
dashboardRoute.get('/general', requireRole('general_user'), handleGeneralDashboard);

export default dashboardRoute;
