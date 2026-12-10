import { useAuthStore } from '@/stores/authStore';
import { useMe } from '@/features/auth/api';

/**
 * Permissions of the signed-in staff member, from GET /users/me.
 * `ready` is false until that call has answered. These checks only hide things; the server enforces them.
 */
export function useAccess() {
  const user = useAuthStore((s) => s.user);
  const me = useMe();
  const permissions = me.data?.permissions ?? [];
  return {
    user,
    ready: !me.isPending,
    permissions,
    can: (permission) => permissions.includes(permission),
  };
}
