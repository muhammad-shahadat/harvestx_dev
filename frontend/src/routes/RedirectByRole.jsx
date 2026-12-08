import { Navigate } from 'react-router';
import { useAuthStore } from '@/stores/authStore';
import { homePathForRole } from '@/lib/roleHome';

/** Sends the signed-in user to the home of their role. Used for `/` and for a role on the wrong page. */
export default function RedirectByRole() {
  const user = useAuthStore((s) => s.user);
  return <Navigate to={homePathForRole(user?.role)} replace />;
}
