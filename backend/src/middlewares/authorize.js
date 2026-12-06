import createHttpError from 'http-errors';
import { STAFF_ROLES } from '../config/staff.js';

// All three read req.user, which authenticate loaded from the database for this request (FR-2b).
const forbidden = () => createHttpError(403, 'You may not do this', { code: 'FORBIDDEN' });

export const requireRole =
  (...roles) =>
  (req, res, next) => {
    next(roles.includes(req.user.role) ? undefined : forbidden());
  };

// The role is checked too: a permission row left on a non-staff account must grant nothing.
export const requirePermission = (permission) => (req, res, next) => {
  const allowed =
    STAFF_ROLES.includes(req.user.role) && req.user.permissions.includes(permission);
  next(allowed ? undefined : forbidden());
};

// For staff screens that several duties need, such as order oversight (API_PLAN Module 6).
export const requireAnyPermission =
  (...permissions) =>
  (req, res, next) => {
    const allowed =
      STAFF_ROLES.includes(req.user.role) &&
      permissions.some((permission) => req.user.permissions.includes(permission));
    next(allowed ? undefined : forbidden());
  };

// One path that a party and staff both use (API_PLAN Module 7). Staff holding `permission` stay on
// this route, which has its own handler and query; everyone else goes on to the party route
// registered after it for the same path.
export const staffRouteFor = (permission) => (req, res, next) => {
  const allowed =
    STAFF_ROLES.includes(req.user.role) && req.user.permissions.includes(permission);
  next(allowed ? undefined : 'route');
};

// The same for a path whose staff route is for administrators only: a logistics operator holding
// the permission stays a party there, so their own record is still reachable.
export const adminRouteFor = (permission) => (req, res, next) => {
  const allowed = req.user.role === 'admin' && req.user.permissions.includes(permission);
  next(allowed ? undefined : 'route');
};

// FR-2e: a suspended account may log in and read, but not start new commercial activity.
export const requireActiveAccount = (req, res, next) => {
  next(
    req.user.account_status === 'active'
      ? undefined
      : createHttpError(403, 'This account is suspended', { code: 'ACCOUNT_SUSPENDED' }),
  );
};
