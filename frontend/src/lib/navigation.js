import {
  Boxes,
  ClipboardList,
  FileCheck,
  FilePlus,
  Flag,
  Handshake,
  House,
  ImageOff,
  LayoutDashboard,
  LifeBuoy,
  MapPin,
  MessageCircle,
  MessageSquareWarning,
  Package,
  Receipt,
  RefreshCcw,
  Route,
  Scale,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  ShieldAlert,
  Sprout,
  Store,
  Tags,
  TrendingUp,
  Truck,
  TriangleAlert,
  UserCog,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  Weight,
  Percent,
  Ban,
  Banknote,
  FileSpreadsheet,
  Layers,
  Wheat,
  Gauge,
} from 'lucide-react';
import { PERMISSIONS as P, ROLES } from '@/lib/constants';

/** Bottom tabs (mobile) and sidebar (from lg) per role. `label` is an i18n key. */
export const APP_TABS = {
  [ROLES.BUYER]: [
    { to: '/buyer', label: 'nav.home', icon: House, end: true },
    { to: '/browse', label: 'nav.browse', icon: Search },
    { to: '/orders', label: 'nav.orders', icon: Package },
    { to: '/chats', label: 'nav.chat', icon: MessageCircle },
    { to: '/account', label: 'nav.account', icon: UserRound },
  ],
  [ROLES.FARMER]: [
    { to: '/farmer', label: 'nav.home', icon: House, end: true },
    { to: '/farmer/listings', label: 'nav.listings', icon: Sprout },
    { to: '/orders', label: 'nav.orders', icon: Package },
    { to: '/chats', label: 'nav.chat', icon: MessageCircle },
    { to: '/account', label: 'nav.account', icon: UserRound },
  ],
  [ROLES.GENERAL_USER]: [
    { to: '/home', label: 'nav.home', icon: House, end: true },
    { to: '/browse', label: 'nav.browse', icon: Search },
    { to: '/apply', label: 'nav.apply', icon: FilePlus },
    { to: '/account', label: 'nav.account', icon: UserRound },
  ],
};

/** Extra links in the avatar menu, before "My account" and "Log out". */
export const MENU_LINKS = {
  [ROLES.BUYER]: [
    { to: '/buyer/demand-requests', label: 'nav.demandRequests', icon: ClipboardList },
    { to: '/complaints', label: 'nav.complaints', icon: TriangleAlert },
  ],
  [ROLES.FARMER]: [
    { to: '/farmer/demand-board', label: 'nav.demandBoard', icon: ClipboardList },
    { to: '/farmer/payouts', label: 'nav.payouts', icon: Wallet },
    { to: '/farmer/payout-method', label: 'payouts.method.title', icon: Wallet },
    { to: '/complaints', label: 'nav.complaints', icon: TriangleAlert },
  ],
  [ROLES.GENERAL_USER]: [],
};

/**
 * Staff sidebar. An item shows when the staff member has `permission`, or any of `anyOf`;
 * `role` limits an item to one role. No condition: shown to every staff member.
 * `built: true` marks an item whose screens exist; the others stay hidden until their step sets the flag.
 */
export const STAFF_NAV = [
  {
    group: 'staff.groups.overview',
    items: [
      { to: '/admin', label: 'staff.nav.dashboard', icon: LayoutDashboard, role: ROLES.ADMIN, end: true, built: true },
      { to: '/logistics', label: 'staff.nav.logisticsDashboard', icon: Gauge, permission: P.LOGISTICS, end: true, built: true },
    ],
  },
  {
    group: 'staff.groups.people',
    items: [
      { to: '/admin/users', label: 'staff.nav.users', icon: Users, permission: P.USER_MANAGEMENT, built: true },
      { to: '/admin/staff', label: 'staff.nav.staff', icon: UserCog, permission: P.USER_MANAGEMENT, built: true },
      { to: '/admin/applications', label: 'staff.nav.applications', icon: FileCheck, permission: P.APPROVALS, built: true },
      { to: '/admin/audit', label: 'staff.nav.audit', icon: ScrollText, permission: P.AUDIT_VIEW, built: true },
    ],
  },
  {
    group: 'staff.groups.listings',
    items: [
      { to: '/admin/listings', label: 'staff.nav.listings', icon: Sprout, permission: P.LISTING_MODERATION, built: true },
      { to: '/admin/flagged-images', label: 'staff.nav.flaggedImages', icon: ImageOff, permission: P.LISTING_MODERATION, built: true },
      { to: '/admin/demand', label: 'staff.nav.demand', icon: ClipboardList, permission: P.LISTING_MODERATION, built: true },
    ],
  },
  {
    group: 'staff.groups.communication',
    items: [
      { to: '/admin/reports', label: 'staff.nav.reports', icon: Flag, permission: P.REPORTS, built: true },
      { to: '/admin/masking-events', label: 'staff.nav.maskingEvents', icon: MessageSquareWarning, permission: P.REPORTS, built: true },
      { to: '/admin/support', label: 'staff.nav.support', icon: LifeBuoy, permission: P.REPORTS },
    ],
  },
  {
    group: 'staff.groups.money',
    items: [
      {
        to: '/admin/orders',
        label: 'staff.nav.orders',
        icon: Package,
        anyOf: [P.USER_MANAGEMENT, P.REFUNDS, P.PAYOUTS, P.RECONCILIATION, P.REPORTS],
        built: true,
      },
      { to: '/admin/cancellation-requests', label: 'staff.nav.cancellations', icon: Ban, permission: P.REFUNDS, built: true },
      { to: '/admin/refunds', label: 'staff.nav.refunds', icon: RefreshCcw, permission: P.REFUNDS, built: true },
      { to: '/admin/late-payments', label: 'staff.nav.latePayments', icon: Receipt, permission: P.REFUNDS, built: true },
      { to: '/admin/complaints', label: 'staff.nav.complaints', icon: ShieldAlert, permission: P.REFUNDS, built: true },
      { to: '/admin/payout-methods', label: 'staff.nav.payoutMethods', icon: Banknote, permission: P.PAYOUTS },
      { to: '/admin/settlements', label: 'staff.nav.settlements', icon: Handshake, permission: P.PAYOUTS },
      { to: '/admin/payouts', label: 'staff.nav.payouts', icon: Wallet, permission: P.PAYOUTS },
      { to: '/admin/reconciliation', label: 'staff.nav.reconciliation', icon: Scale, permission: P.RECONCILIATION },
      { to: '/admin/reports-export', label: 'staff.nav.reportsExport', icon: FileSpreadsheet, permission: P.RECONCILIATION },
    ],
  },
  {
    group: 'staff.groups.catalogue',
    items: [
      { to: '/admin/crops', label: 'staff.nav.crops', icon: Wheat, permission: P.MASTER_DATA, built: true },
      { to: '/admin/units', label: 'staff.nav.units', icon: Weight, permission: P.MASTER_DATA, built: true },
      { to: '/admin/locations', label: 'staff.nav.locations', icon: MapPin, permission: P.MASTER_DATA, built: true },
      { to: '/admin/markets', label: 'staff.nav.markets', icon: Store, permission: P.MASTER_DATA, built: true },
      { to: '/admin/price-entries', label: 'staff.nav.priceEntries', icon: TrendingUp, permission: P.PRICE_ENTRIES, built: true },
      { to: '/admin/settings', label: 'staff.nav.settings', icon: Settings, permission: P.SETTINGS, built: true },
      { to: '/admin/policies', label: 'staff.nav.policies', icon: ShieldCheck, permission: P.SETTINGS, built: true },
      { to: '/admin/promotions', label: 'staff.nav.promotions', icon: Percent, permission: P.SETTINGS, built: true },
      { to: '/admin/coverage', label: 'staff.nav.coverage', icon: Route, anyOf: [P.SETTINGS, P.LOGISTICS], built: true },
      { to: '/admin/aggregation', label: 'staff.nav.aggregation', icon: Layers, permission: P.SETTINGS, built: true },
    ],
  },
  {
    group: 'staff.groups.logistics',
    items: [
      { to: '/logistics/orders', label: 'staff.nav.deliveryOrders', icon: Boxes, permission: P.LOGISTICS, built: true },
      { to: '/logistics/pools', label: 'staff.nav.pools', icon: Warehouse, permission: P.LOGISTICS, built: true },
      { to: '/logistics/partners', label: 'staff.nav.partners', icon: Tags, permission: P.LOGISTICS, built: true },
      { to: '/logistics/runs', label: 'staff.nav.runs', icon: Truck, permission: P.LOGISTICS, built: true },
      { to: '/logistics/shipments', label: 'staff.nav.shipments', icon: Package, permission: P.LOGISTICS, built: true },
    ],
  },
];

/** Items the staff member may see, with empty groups removed. */
export function visibleStaffNav({ role, can }) {
  const allowed = (item) =>
    item.built &&
    (!item.role || item.role === role) &&
    (!item.permission || can(item.permission)) &&
    (!item.anyOf || item.anyOf.some(can));
  return STAFF_NAV.map((group) => ({ ...group, items: group.items.filter(allowed) })).filter(
    (group) => group.items.length > 0,
  );
}
