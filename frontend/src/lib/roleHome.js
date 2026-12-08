import { ROLES } from '@/lib/constants';

const HOME_BY_ROLE = {
  [ROLES.GENERAL_USER]: '/home',
  [ROLES.FARMER]: '/farmer',
  [ROLES.BUYER]: '/buyer',
  [ROLES.ADMIN]: '/admin',
  [ROLES.LOGISTICS_OPERATOR]: '/logistics',
};

/** Where each role lands. Unknown role: the public home. */
export function homePathForRole(role) {
  return HOME_BY_ROLE[role] ?? '/';
}

export const STAFF_ROLES = [ROLES.ADMIN, ROLES.LOGISTICS_OPERATOR];
