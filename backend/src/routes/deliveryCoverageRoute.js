import { Router } from 'express';
import {
  handleCreateDeliveryRoute,
  handleCreateServiceArea,
  handleListDeliveryRoutes,
  handleListServiceAreas,
  handleUpdateDeliveryRoute,
  handleUpdateServiceArea,
} from '../controllers/deliveryCoverageController.js';
import { authenticate } from '../middlewares/authenticate.js';
import { requireAnyPermission, requirePermission, requireRole } from '../middlewares/authorize.js';
import { validate } from '../middlewares/validate.js';
import {
  createDeliveryRouteValidator,
  createServiceAreaValidator,
  listDeliveryRoutesValidator,
  listServiceAreasValidator,
  updateDeliveryRouteValidator,
  updateServiceAreaValidator,
} from '../validators/deliveryCoverageValidator.js';

// FR-26a, FR-26b, FR-38a. Mounted at /admin. Operations staff read coverage to plan deliveries;
// only administrators with `settings` change it.
const deliveryCoverageRoute = Router();

const readers = [
  authenticate,
  requireRole('admin', 'logistics_operator'),
  requireAnyPermission('logistics', 'settings'),
];
const writers = [authenticate, requireRole('admin'), requirePermission('settings')];

deliveryCoverageRoute.get(
  '/service-areas',
  readers,
  listServiceAreasValidator,
  validate,
  handleListServiceAreas,
);
deliveryCoverageRoute.post(
  '/service-areas',
  writers,
  createServiceAreaValidator,
  validate,
  handleCreateServiceArea,
);
deliveryCoverageRoute.patch(
  '/service-areas/:id',
  writers,
  updateServiceAreaValidator,
  validate,
  handleUpdateServiceArea,
);
deliveryCoverageRoute.get(
  '/delivery-routes',
  readers,
  listDeliveryRoutesValidator,
  validate,
  handleListDeliveryRoutes,
);
deliveryCoverageRoute.post(
  '/delivery-routes',
  writers,
  createDeliveryRouteValidator,
  validate,
  handleCreateDeliveryRoute,
);
deliveryCoverageRoute.patch(
  '/delivery-routes/:id',
  writers,
  updateDeliveryRouteValidator,
  validate,
  handleUpdateDeliveryRoute,
);

export default deliveryCoverageRoute;
