// FR-35. Read-only: each function runs its queries one after another on the caller's transaction.
import { AGGREGATION_STAFF_NOTIFICATIONS } from '../config/aggregation.js';
import { DASHBOARD_ITEM_LIMIT as LIMIT } from '../config/dashboards.js';
import { findPools } from '../models/aggregationPoolModel.js';
import { countConversations, findConversations } from '../models/conversationModel.js';
import * as dashboard from '../models/dashboardModel.js';
import { countFlaggedPhotos, findFlaggedPhotos } from '../models/listingModerationModel.js';
import { countLogisticsOrders, findLogisticsOrders } from '../models/logisticsOrderModel.js';
import {
  countReconciliationItems,
  findReconciliationItems,
} from '../models/reconciliationModel.js';
import { findOwnUser } from '../models/userModel.js';
import { publicImageUrl } from './uploadService.js';

const FIRST = { limit: LIMIT, offset: 0 };

const conversationSummary = async (client, userId) => ({
  total: await countConversations(client, userId),
  unread_count: await dashboard.countOwnUnreadMessages(client, userId),
  items: await findConversations(client, userId, FIRST),
});

const orderSummary = async (client, side, userId) => ({
  counts: await dashboard.countOwnOrdersByStatus(client, side, userId),
  items: await dashboard.findOwnRecentOrders(client, side, userId, LIMIT),
});

// FR-35a.
export const farmerDashboard = async (client, farmerId) => ({
  listings: {
    counts: await dashboard.countOwnListingsByStatus(client, farmerId),
    items: await dashboard.findOwnRecentListings(client, farmerId, LIMIT),
  },
  inquiries: await conversationSummary(client, farmerId),
  orders: await orderSummary(client, 'farmer', farmerId),
  payouts: {
    totals: await dashboard.sumOwnPayoutsByStatus(client, farmerId),
    items: await dashboard.findOwnRecentPayouts(client, farmerId, LIMIT),
  },
  demand_offers: {
    counts: await dashboard.countOwnOffersByStatus(client, farmerId),
    items: await dashboard.findOwnRecentOffers(client, farmerId, LIMIT),
  },
});

// FR-35b.
export const buyerDashboard = async (client, buyerId) => ({
  conversations: await conversationSummary(client, buyerId),
  orders: await orderSummary(client, 'buyer', buyerId),
  payments: {
    totals: await dashboard.sumOwnPaymentsByStatus(client, buyerId),
    items: await dashboard.findOwnRecentPayments(client, buyerId, LIMIT),
  },
  deliveries: {
    counts: await dashboard.countOwnShipmentsByStatus(client, buyerId),
    items: await dashboard.findOwnRecentShipments(client, buyerId, LIMIT),
  },
  demand_requests: {
    counts: await dashboard.countOwnDemandsByStatus(client, buyerId),
    items: await dashboard.findOwnRecentDemands(client, buyerId, LIMIT),
  },
});

const flaggedImages = async (client) => ({
  count: await countFlaggedPhotos(client),
  items: (await findFlaggedPhotos(client, FIRST)).map(({ storage_key: key, ...photo }) => ({
    ...photo,
    url: publicImageUrl(key),
  })),
});

const discrepancies = async (client) => {
  const filter = { status: 'open', recordType: null, recordId: null };
  return {
    count: await countReconciliationItems(client, filter),
    items: await findReconciliationItems(client, filter, FIRST),
  };
};

const aggregationProgress = async (client) => ({
  counts: await dashboard.countPoolsByStatus(client),
  items: await findPools(client, { status: 'collecting', districtId: null, cropId: null }, FIRST),
});

// FR-35c. Each section needs the permission that guards the screen it summarises; a section the
// administrator may not open is neither queried nor named in the answer.
const ADMIN_SECTIONS = [
  ['pending_approvals', 'approvals', (client) => dashboard.findPendingApplications(client, LIMIT)],
  ['flagged_images', 'listing_moderation', flaggedImages],
  ['reports', 'reports', (client) => dashboard.findOpenReports(client, LIMIT)],
  ['open_complaints', 'refunds', (client) => dashboard.findOpenComplaints(client, LIMIT)],
  ['refunds', 'refunds', (client) => dashboard.findRefundWork(client, LIMIT)],
  ['payouts', 'payouts', (client) => dashboard.findPayoutWork(client, LIMIT)],
  ['payment_discrepancies', 'reconciliation', discrepancies],
  ['aggregation_progress', 'logistics', aggregationProgress],
];

export const adminDashboard = async (client, permissions) => {
  const sections = {};
  for (const [name, permission, load] of ADMIN_SECTIONS) {
    if (permissions.includes(permission)) {
      sections[name] = await load(client);
    }
  }
  return sections;
};

const orderQueue = async (client, stage) => ({
  count: await countLogisticsOrders(client, stage),
  items: await findLogisticsOrders(client, stage, FIRST),
});

// FR-35d.
export const logisticsDashboard = async (client, operatorId) => ({
  awaiting_delivery_plan: await orderQueue(client, 'awaiting_plan'),
  awaiting_assignment: await orderQueue(client, 'awaiting_assignment'),
  pickups: {
    run_counts: await dashboard.countRunsByStatus(client),
    ...(await dashboard.findPickups(client, LIMIT)),
  },
  shipments: { counts: await dashboard.countShipmentsByStatus(client) },
  delivery_exceptions: await dashboard.findDeliveryExceptions(client, LIMIT),
  threshold_notices: await dashboard.findOwnNoticesOfType(
    client,
    operatorId,
    AGGREGATION_STAFF_NOTIFICATIONS.reached,
    LIMIT,
  ),
});

// FR-35e. mobile_number goes only to GET and PATCH /users/me (FR-1f).
export const generalDashboard = async (client, userId) => {
  const { mobile_number: omitted, ...profile } = await findOwnUser(client, userId);
  return { profile, applications: await dashboard.findOwnLatestApplications(client, userId) };
};
