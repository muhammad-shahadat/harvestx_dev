import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { PageSkeleton } from '@/components/common/Skeletons';
import PublicLayout from '@/layouts/PublicLayout';
import AppLayout from '@/layouts/AppLayout';
import StaffLayout from '@/layouts/StaffLayout';
import RequireAuth from '@/routes/RequireAuth';
import RequireRole from '@/routes/RequireRole';
import RequirePermission from '@/routes/RequirePermission';
import { PERMISSIONS, ROLES } from '@/lib/constants';
import { STAFF_ROLES } from '@/lib/roleHome';

// Every module's pages are loaded on demand. Later steps add their routes here, each with `lazy(() => import(...))`,
// inside the guard that fits. Admin and logistics code sits only under StaffLayout, so buyers and farmers never load it.
const LandingPage = lazy(() => import('@/pages/LandingPage'));
const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const VerifyEmailPage = lazy(() => import('@/features/auth/pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/features/auth/pages/ResetPasswordPage'));
const RoleHomePage = lazy(() => import('@/pages/RoleHomePage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));
const DevUiPage = import.meta.env.DEV ? lazy(() => import('@/pages/DevUiPage')) : null;

export default function AppRoutes() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        {DevUiPage && <Route path="/dev/ui" element={<DevUiPage />} />}

        <Route element={<RequireAuth />}>
          {/* Buyer, farmer, general user */}
          <Route element={<RequireRole roles={[ROLES.GENERAL_USER, ROLES.FARMER, ROLES.BUYER]} />}>
            <Route element={<AppLayout />}>
              <Route element={<RequireRole roles={[ROLES.GENERAL_USER]} />}>
                <Route path="/home" element={<RoleHomePage />} />
              </Route>
              <Route element={<RequireRole roles={[ROLES.FARMER]} />}>
                <Route path="/farmer" element={<RoleHomePage />} />
              </Route>
              <Route element={<RequireRole roles={[ROLES.BUYER]} />}>
                <Route path="/buyer" element={<RoleHomePage />} />
              </Route>
            </Route>
          </Route>

          {/* Admin and logistics */}
          <Route element={<RequireRole roles={STAFF_ROLES} />}>
            <Route element={<StaffLayout />}>
              <Route element={<RequireRole roles={[ROLES.ADMIN]} />}>
                <Route path="/admin" element={<RoleHomePage />} />
              </Route>
              <Route element={<RequirePermission permission={PERMISSIONS.LOGISTICS} />}>
                <Route path="/logistics" element={<RoleHomePage />} />
              </Route>
            </Route>
          </Route>
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
