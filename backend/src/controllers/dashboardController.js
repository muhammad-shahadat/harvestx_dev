import { withTx } from '../config/db.js';
import {
  adminDashboard,
  buyerDashboard,
  farmerDashboard,
  generalDashboard,
  logisticsDashboard,
} from '../services/dashboardService.js';
import { successResponse } from '../utils/response.js';

// FR-35. No parameters: what is shown comes only from the account loaded for this request.
const dashboardHandler = (load) => async (req, res) => {
  const payload = await withTx((client) => load(client, req.user));
  successResponse(res, { payload });
};

export const handleFarmerDashboard = dashboardHandler((client, user) =>
  farmerDashboard(client, user.id),
);
export const handleBuyerDashboard = dashboardHandler((client, user) =>
  buyerDashboard(client, user.id),
);
export const handleAdminDashboard = dashboardHandler((client, user) =>
  adminDashboard(client, user.permissions),
);
export const handleLogisticsDashboard = dashboardHandler((client, user) =>
  logisticsDashboard(client, user.id),
);
export const handleGeneralDashboard = dashboardHandler((client, user) =>
  generalDashboard(client, user.id),
);
