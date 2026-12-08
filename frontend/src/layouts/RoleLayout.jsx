import { useAuthStore } from '@/stores/authStore';
import { STAFF_ROLES } from '@/lib/roleHome';
import AppLayout from '@/layouts/AppLayout';
import StaffLayout from '@/layouts/StaffLayout';

/** For pages every signed-in role may open (account, notifications, policies): the layout that fits the role. */
export default function RoleLayout() {
  const role = useAuthStore((s) => s.user?.role);
  return STAFF_ROLES.includes(role) ? <StaffLayout /> : <AppLayout />;
}
