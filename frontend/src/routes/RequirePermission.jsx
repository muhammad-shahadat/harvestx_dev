import { Outlet } from 'react-router';
import { useAccess } from '@/features/auth/useAccess';
import ForbiddenState from '@/components/common/ForbiddenState';
import { PageSkeleton } from '@/components/common/Skeletons';

/** Shows the page only when the staff member holds one of the permissions; otherwise the "no permission" state. */
export default function RequirePermission({ permission, anyOf }) {
  const { ready, can } = useAccess();
  if (!ready) return <PageSkeleton />;
  const needed = anyOf ?? [permission];
  if (!needed.some(can)) return <ForbiddenState />;
  return <Outlet />;
}
