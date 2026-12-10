import { Outlet } from 'react-router';
import { useAuthStore } from '@/stores/authStore';
import RedirectByRole from '@/routes/RedirectByRole';

/** Lets only the listed roles through; anyone else goes to the home of their own role. */
export default function RequireRole({ roles }) {
  const role = useAuthStore((s) => s.user?.role);
  if (!roles.includes(role)) return <RedirectByRole />;
  return <Outlet />;
}
