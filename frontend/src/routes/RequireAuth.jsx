import { Navigate, Outlet, useLocation } from 'react-router';
import { Loader2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/stores/authStore';
import { bootstrapSession } from '@/features/auth/api';
import ServerUnreachableState from '@/components/common/ServerUnreachableState';

/** Lets signed-in users through. Waits while the session loads; anonymous users go to /login?next=. */
export default function RequireAuth() {
  const { t } = useTranslation();
  const status = useAuthStore((s) => s.status);
  const location = useLocation();

  if (status === 'loading') {
    return (
      <div className="flex min-h-svh items-center justify-center" role="status">
        <Loader2 className="size-8 animate-spin text-primary" aria-hidden="true" />
        <span className="sr-only">{t('common.loading')}</span>
      </div>
    );
  }
  if (status === 'unreachable') return <ServerUnreachableState onRetry={bootstrapSession} />;
  if (status === 'anonymous') {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  return <Outlet />;
}
