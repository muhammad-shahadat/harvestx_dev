import { FileText, Flag, LifeBuoy, MapPin, ScrollText, ShieldBan } from 'lucide-react';
import { ROLES } from '@/lib/constants';

const APPLICANT_ROLES = [ROLES.GENERAL_USER, ROLES.FARMER, ROLES.BUYER];

/**
 * Links on /account. `ready` is false until the step that builds the page exists (FE-Step 11 for blocks and
 * reports, FE-Step 22 for support); such a link is not shown, so no one lands on a missing page.
 * `roles` limits a link to some roles.
 */
export const ACCOUNT_LINKS = [
  { to: '/account/addresses', label: 'account.links.addresses', icon: MapPin, ready: true },
  { to: '/account/blocks', label: 'account.links.blocks', icon: ShieldBan, ready: false },
  { to: '/account/reports', label: 'account.links.reports', icon: Flag, ready: false },
  { to: '/applications', label: 'account.links.applications', icon: FileText, ready: true, roles: APPLICANT_ROLES },
  { to: '/support', label: 'account.links.support', icon: LifeBuoy, ready: false },
  { to: '/policies', label: 'account.links.policies', icon: ScrollText, ready: true },
];

/** Support page exists (FE-Step 22). The suspended page links to it only then. */
export const SUPPORT_READY = false;

export const visibleAccountLinks = (role) =>
  ACCOUNT_LINKS.filter((link) => link.ready && (!link.roles || link.roles.includes(role)));
