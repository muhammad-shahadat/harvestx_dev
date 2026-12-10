import { lazy, Suspense } from 'react';
import { Route, Routes } from 'react-router';
import { PageSkeleton } from '@/components/common/Skeletons';
import PublicLayout from '@/layouts/PublicLayout';
import AppLayout from '@/layouts/AppLayout';
import PaymentLayout from '@/layouts/PaymentLayout';
import RoleLayout from '@/layouts/RoleLayout';
import StaffLayout from '@/layouts/StaffLayout';
import RequireAuth from '@/routes/RequireAuth';
import RequireRole from '@/routes/RequireRole';
import RequirePermission from '@/routes/RequirePermission';
import { PERMISSIONS, ROLES } from '@/lib/constants';
import { STAFF_ROLES } from '@/lib/roleHome';

// Every module's pages are loaded on demand. Later steps add their routes here, each with `lazy(() => import(...))`,
// inside the guard that fits. Admin and logistics code sits only under StaffLayout, so buyers and farmers never load it.
const LandingPage = lazy(() => import('@/pages/LandingPage'));
const LoginPage = lazy(() => import('@/features/auth/pages/LoginPage'));
const RegisterPage = lazy(() => import('@/features/auth/pages/RegisterPage'));
const VerifyEmailPage = lazy(() => import('@/features/auth/pages/VerifyEmailPage'));
const ForgotPasswordPage = lazy(() => import('@/features/auth/pages/ForgotPasswordPage'));
const ResetPasswordPage = lazy(() => import('@/features/auth/pages/ResetPasswordPage'));
const GeneralHomePage = lazy(() => import('@/features/dashboards/pages/GeneralHomePage'));
const AccountPage = lazy(() => import('@/features/account/pages/AccountPage'));
const SuspendedPage = lazy(() => import('@/features/account/pages/SuspendedPage'));
const AddressesPage = lazy(() => import('@/features/account/pages/AddressesPage'));
const NotificationsPage = lazy(() => import('@/features/notifications/pages/NotificationsPage'));
const ApplyPage = lazy(() => import('@/features/applications/pages/ApplyPage'));
const FarmerApplicationPage = lazy(() => import('@/features/applications/pages/FarmerApplicationPage'));
const BuyerApplicationPage = lazy(() => import('@/features/applications/pages/BuyerApplicationPage'));
const ApplicationsPage = lazy(() => import('@/features/applications/pages/ApplicationsPage'));
const AdminApplicationsPage = lazy(() => import('@/features/admin/pages/AdminApplicationsPage'));
const AdminApplicationDetailPage = lazy(() => import('@/features/admin/pages/AdminApplicationDetailPage'));
const AdminHomePage = lazy(() => import('@/features/dashboards/pages/AdminHomePage'));
const AdminUsersPage = lazy(() => import('@/features/admin/pages/AdminUsersPage'));
const AdminUserDetailPage = lazy(() => import('@/features/admin/pages/AdminUserDetailPage'));
const AdminStaffPage = lazy(() => import('@/features/admin/pages/AdminStaffPage'));
const AdminAuditPage = lazy(() => import('@/features/admin/pages/AdminAuditPage'));
const AdminListingsPage = lazy(() => import('@/features/admin/pages/AdminListingsPage'));
const AdminListingDetailPage = lazy(() => import('@/features/admin/pages/AdminListingDetailPage'));
const AdminFlaggedImagesPage = lazy(() => import('@/features/admin/pages/AdminFlaggedImagesPage'));
const AdminDemandPage = lazy(() => import('@/features/admin/pages/AdminDemandPage'));
const AdminReportsPage = lazy(() => import('@/features/admin/pages/AdminReportsPage'));
const AdminReportDetailPage = lazy(() => import('@/features/admin/pages/AdminReportDetailPage'));
const AdminMaskingEventsPage = lazy(() => import('@/features/admin/pages/AdminMaskingEventsPage'));
const AdminCropsPage = lazy(() => import('@/features/admin/pages/AdminCropsPage'));
const AdminUnitsPage = lazy(() => import('@/features/admin/pages/AdminUnitsPage'));
const AdminLocationsPage = lazy(() => import('@/features/admin/pages/AdminLocationsPage'));
const AdminMarketsPage = lazy(() => import('@/features/admin/pages/AdminMarketsPage'));
const AdminSettingsPage = lazy(() => import('@/features/admin/pages/AdminSettingsPage'));
const AdminPoliciesPage = lazy(() => import('@/features/admin/pages/AdminPoliciesPage'));
const AdminPromotionsPage = lazy(() => import('@/features/admin/pages/AdminPromotionsPage'));
const AdminPriceEntriesPage = lazy(() => import('@/features/admin/pages/AdminPriceEntriesPage'));
const AdminCoveragePage = lazy(() => import('@/features/admin/pages/AdminCoveragePage'));
const AdminAggregationPage = lazy(() => import('@/features/admin/pages/AdminAggregationPage'));
const AdminOrdersPage = lazy(() => import('@/features/admin/pages/AdminOrdersPage'));
const AdminOrderDetailPage = lazy(() => import('@/features/admin/pages/AdminOrderDetailPage'));
const AdminCancellationRequestsPage = lazy(() => import('@/features/admin/pages/AdminCancellationRequestsPage'));
const AdminRefundsPage = lazy(() => import('@/features/admin/pages/AdminRefundsPage'));
const AdminLatePaymentsPage = lazy(() => import('@/features/admin/pages/AdminLatePaymentsPage'));
const AdminComplaintsPage = lazy(() => import('@/features/admin/pages/AdminComplaintsPage'));
const AdminComplaintDetailPage = lazy(() => import('@/features/admin/pages/AdminComplaintDetailPage'));
const AdminPayoutMethodsPage = lazy(() => import('@/features/admin/pages/AdminPayoutMethodsPage'));
const AdminSettlementsPage = lazy(() => import('@/features/admin/pages/AdminSettlementsPage'));
const AdminPayoutsPage = lazy(() => import('@/features/admin/pages/AdminPayoutsPage'));
const AdminReconciliationPage = lazy(() => import('@/features/admin/pages/AdminReconciliationPage'));
const AdminReportsExportPage = lazy(() => import('@/features/admin/pages/AdminReportsExportPage'));
const AdminSupportPage = lazy(() => import('@/features/admin/pages/AdminSupportPage'));
const AdminSupportDetailPage = lazy(() => import('@/features/admin/pages/AdminSupportDetailPage'));
const LogisticsHomePage = lazy(() => import('@/features/logistics/pages/LogisticsHomePage'));
const LogisticsOrdersPage = lazy(() => import('@/features/logistics/pages/LogisticsOrdersPage'));
const LogisticsPoolsPage = lazy(() => import('@/features/logistics/pages/LogisticsPoolsPage'));
const LogisticsPartnersPage = lazy(() => import('@/features/logistics/pages/LogisticsPartnersPage'));
const LogisticsRunsPage = lazy(() => import('@/features/logistics/pages/LogisticsRunsPage'));
const LogisticsRunDetailPage = lazy(() => import('@/features/logistics/pages/LogisticsRunDetailPage'));
const LogisticsShipmentsPage = lazy(() => import('@/features/logistics/pages/LogisticsShipmentsPage'));
const LogisticsShipmentDetailPage = lazy(() => import('@/features/logistics/pages/LogisticsShipmentDetailPage'));
const PoliciesPage = lazy(() => import('@/features/policies/pages/PoliciesPage'));
const BrowsePage = lazy(() => import('@/features/browse/pages/BrowsePage'));
const UpazilaBrowsePage = lazy(() => import('@/features/browse/pages/UpazilaBrowsePage'));
const ListingDetailPage = lazy(() => import('@/features/browse/pages/ListingDetailPage'));
const BuyerHomePage = lazy(() => import('@/features/dashboards/pages/BuyerHomePage'));
const DemandRequestsPage = lazy(() => import('@/features/demand/pages/DemandRequestsPage'));
const NewDemandRequestPage = lazy(() => import('@/features/demand/pages/NewDemandRequestPage'));
const DemandRequestDetailPage = lazy(() => import('@/features/demand/pages/DemandRequestDetailPage'));
const DemandBoardPage = lazy(() => import('@/features/demand/pages/DemandBoardPage'));
const DemandBoardDetailPage = lazy(() => import('@/features/demand/pages/DemandBoardDetailPage'));
const MyOffersPage = lazy(() => import('@/features/demand/pages/MyOffersPage'));
const FarmerHomePage = lazy(() => import('@/features/dashboards/pages/FarmerHomePage'));
const PayoutMethodPage = lazy(() => import('@/features/payouts/pages/PayoutMethodPage'));
const PayoutsPage = lazy(() => import('@/features/payouts/pages/PayoutsPage'));
const FarmerListingsPage = lazy(() => import('@/features/listings/pages/FarmerListingsPage'));
const NewListingPage = lazy(() => import('@/features/listings/pages/NewListingPage'));
const EditListingPage = lazy(() => import('@/features/listings/pages/EditListingPage'));
const FarmerListingDetailPage = lazy(() => import('@/features/listings/pages/FarmerListingDetailPage'));
const ChatsPage = lazy(() => import('@/features/chat/pages/ChatsPage'));
const ChatPage = lazy(() => import('@/features/chat/pages/ChatPage'));
const BlocksPage = lazy(() => import('@/features/chat/pages/BlocksPage'));
const OrderDetailPage = lazy(() => import('@/features/orders/pages/OrderDetailPage'));
const NewOrderPage = lazy(() => import('@/features/orders/pages/NewOrderPage'));
const OrdersPage = lazy(() => import('@/features/orders/pages/OrdersPage'));
const CheckoutPage = lazy(() => import('@/features/checkout/pages/CheckoutPage'));
const FakePaymentPage = lazy(() => import('@/features/checkout/pages/FakePaymentPage'));
const PaymentResultPage = lazy(() => import('@/features/checkout/pages/PaymentResultPage'));
const ComplaintsPage = lazy(() => import('@/features/complaints/pages/ComplaintsPage'));
const ComplaintDetailPage = lazy(() => import('@/features/complaints/pages/ComplaintDetailPage'));
const ComplaintFormPage = lazy(() => import('@/features/complaints/pages/ComplaintFormPage'));
const SupportPage = lazy(() => import('@/features/support/pages/SupportPage'));
const NewSupportRequestPage = lazy(() => import('@/features/support/pages/NewSupportRequestPage'));
const SupportDetailPage = lazy(() => import('@/features/support/pages/SupportDetailPage'));
const MyReportsPage = lazy(() => import('@/features/reports/pages/MyReportsPage'));
const PricesPage = lazy(() => import('@/features/prices/pages/PricesPage'));
const CropPricePage = lazy(() => import('@/features/prices/pages/CropPricePage'));
const NotFoundPage = lazy(() => import('@/pages/NotFoundPage'));
const DevUiPage = import.meta.env.DEV ? lazy(() => import('@/pages/DevUiPage')) : null;

export default function AppRoutes() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Routes>
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/verify-email" element={<VerifyEmailPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/reset-password" element={<ResetPasswordPage />} />
        </Route>

        {DevUiPage && <Route path="/dev/ui" element={<DevUiPage />} />}

        <Route element={<RequireAuth />}>
          {/* Buyer, farmer, general user */}
          <Route element={<RequireRole roles={[ROLES.GENERAL_USER, ROLES.FARMER, ROLES.BUYER]} />}>
            <Route element={<AppLayout />}>
              <Route element={<RequireRole roles={[ROLES.GENERAL_USER]} />}>
                <Route path="/home" element={<GeneralHomePage />} />
                <Route path="/apply" element={<ApplyPage />} />
                <Route path="/apply/farmer" element={<FarmerApplicationPage />} />
                <Route path="/apply/buyer" element={<BuyerApplicationPage />} />
              </Route>
              <Route element={<RequireRole roles={[ROLES.FARMER]} />}>
                <Route path="/farmer" element={<FarmerHomePage />} />
                <Route path="/farmer/payout-method" element={<PayoutMethodPage />} />
                <Route path="/farmer/payouts" element={<PayoutsPage />} />
                <Route path="/farmer/listings" element={<FarmerListingsPage />} />
                <Route path="/farmer/listings/new" element={<NewListingPage />} />
                <Route path="/farmer/listings/:id" element={<FarmerListingDetailPage />} />
                <Route path="/farmer/listings/:id/edit" element={<EditListingPage />} />
                <Route path="/farmer/demand-board" element={<DemandBoardPage />} />
                <Route path="/farmer/demand-board/:id" element={<DemandBoardDetailPage />} />
                <Route path="/farmer/offers" element={<MyOffersPage />} />
              </Route>
              <Route element={<RequireRole roles={[ROLES.FARMER, ROLES.BUYER]} />}>
                <Route path="/chats" element={<ChatsPage />} />
                <Route path="/chats/:id" element={<ChatPage />} />
                <Route path="/orders" element={<OrdersPage />} />
                <Route path="/orders/:id" element={<OrderDetailPage />} />
                <Route path="/complaints" element={<ComplaintsPage />} />
                <Route path="/complaints/:id" element={<ComplaintDetailPage />} />
              </Route>
              <Route element={<RequireRole roles={[ROLES.BUYER]} />}>
                <Route path="/orders/new" element={<NewOrderPage />} />
                <Route path="/orders/:id/checkout" element={<CheckoutPage />} />
                <Route path="/orders/:id/complaint" element={<ComplaintFormPage />} />
                <Route path="/payments/result" element={<PaymentResultPage />} />
                <Route path="/buyer" element={<BuyerHomePage />} />
                <Route path="/buyer/demand-requests" element={<DemandRequestsPage />} />
                <Route path="/buyer/demand-requests/new" element={<NewDemandRequestPage />} />
                <Route path="/buyer/demand-requests/:id" element={<DemandRequestDetailPage />} />
              </Route>
            </Route>
          </Route>

          {/* The gateway's page has no app navigation of its own */}
          <Route element={<RequireRole roles={[ROLES.BUYER]} />}>
            <Route element={<PaymentLayout />}>
              <Route path="/payments/fake/:merchantRef" element={<FakePaymentPage />} />
            </Route>
          </Route>

          {/* Every signed-in role: the layout follows the role */}
          <Route element={<RoleLayout />}>
            <Route path="/account" element={<AccountPage />} />
            <Route path="/account/suspended" element={<SuspendedPage />} />
            <Route path="/account/addresses" element={<AddressesPage />} />
            <Route path="/account/blocks" element={<BlocksPage />} />
            <Route path="/account/reports" element={<MyReportsPage />} />
            <Route path="/support" element={<SupportPage />} />
            <Route path="/support/new" element={<NewSupportRequestPage />} />
            <Route path="/support/:id" element={<SupportDetailPage />} />
            <Route path="/notifications" element={<NotificationsPage />} />
            <Route path="/applications" element={<ApplicationsPage />} />
            <Route path="/policies" element={<PoliciesPage />} />
            <Route path="/browse" element={<BrowsePage />} />
            <Route path="/browse/upazila/:id" element={<UpazilaBrowsePage />} />
            <Route path="/listings/:id" element={<ListingDetailPage />} />
            <Route path="/prices" element={<PricesPage />} />
            <Route path="/prices/:cropId" element={<CropPricePage />} />
          </Route>

          {/* Admin and logistics */}
          <Route element={<RequireRole roles={STAFF_ROLES} />}>
            <Route element={<StaffLayout />}>
              <Route element={<RequireRole roles={[ROLES.ADMIN]} />}>
                <Route path="/admin" element={<AdminHomePage />} />
                <Route element={<RequirePermission permission={PERMISSIONS.USER_MANAGEMENT} />}>
                  <Route path="/admin/users" element={<AdminUsersPage />} />
                  <Route path="/admin/users/:id" element={<AdminUserDetailPage />} />
                  <Route path="/admin/staff" element={<AdminStaffPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.AUDIT_VIEW} />}>
                  <Route path="/admin/audit" element={<AdminAuditPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.APPROVALS} />}>
                  <Route path="/admin/applications" element={<AdminApplicationsPage />} />
                  <Route path="/admin/applications/:id" element={<AdminApplicationDetailPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.LISTING_MODERATION} />}>
                  <Route path="/admin/listings" element={<AdminListingsPage />} />
                  <Route path="/admin/listings/:id" element={<AdminListingDetailPage />} />
                  <Route path="/admin/flagged-images" element={<AdminFlaggedImagesPage />} />
                  <Route path="/admin/demand" element={<AdminDemandPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.REPORTS} />}>
                  <Route path="/admin/reports" element={<AdminReportsPage />} />
                  <Route path="/admin/reports/:id" element={<AdminReportDetailPage />} />
                  <Route path="/admin/masking-events" element={<AdminMaskingEventsPage />} />
                  <Route path="/admin/support" element={<AdminSupportPage />} />
                  <Route path="/admin/support/:id" element={<AdminSupportDetailPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.PAYOUTS} />}>
                  <Route path="/admin/payout-methods" element={<AdminPayoutMethodsPage />} />
                  <Route path="/admin/settlements" element={<AdminSettlementsPage />} />
                  <Route path="/admin/payouts" element={<AdminPayoutsPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.RECONCILIATION} />}>
                  <Route path="/admin/reconciliation" element={<AdminReconciliationPage />} />
                  <Route path="/admin/reports-export" element={<AdminReportsExportPage />} />
                </Route>
                <Route
                  element={
                    <RequirePermission
                      anyOf={[
                        PERMISSIONS.USER_MANAGEMENT,
                        PERMISSIONS.REFUNDS,
                        PERMISSIONS.PAYOUTS,
                        PERMISSIONS.RECONCILIATION,
                        PERMISSIONS.REPORTS,
                      ]}
                    />
                  }
                >
                  <Route path="/admin/orders" element={<AdminOrdersPage />} />
                  <Route path="/admin/orders/:id" element={<AdminOrderDetailPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.REFUNDS} />}>
                  <Route path="/admin/cancellation-requests" element={<AdminCancellationRequestsPage />} />
                  <Route path="/admin/refunds" element={<AdminRefundsPage />} />
                  <Route path="/admin/late-payments" element={<AdminLatePaymentsPage />} />
                  <Route path="/admin/complaints" element={<AdminComplaintsPage />} />
                  <Route path="/admin/complaints/:id" element={<AdminComplaintDetailPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.MASTER_DATA} />}>
                  <Route path="/admin/crops" element={<AdminCropsPage />} />
                  <Route path="/admin/units" element={<AdminUnitsPage />} />
                  <Route path="/admin/locations" element={<AdminLocationsPage />} />
                  <Route path="/admin/markets" element={<AdminMarketsPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.PRICE_ENTRIES} />}>
                  <Route path="/admin/price-entries" element={<AdminPriceEntriesPage />} />
                </Route>
                <Route element={<RequirePermission permission={PERMISSIONS.SETTINGS} />}>
                  <Route path="/admin/settings" element={<AdminSettingsPage />} />
                  <Route path="/admin/policies" element={<AdminPoliciesPage />} />
                  <Route path="/admin/promotions" element={<AdminPromotionsPage />} />
                  <Route path="/admin/aggregation" element={<AdminAggregationPage />} />
                </Route>
              </Route>
              {/* Read by operations staff too; the page hides the edit buttons from them. */}
              <Route element={<RequirePermission anyOf={[PERMISSIONS.SETTINGS, PERMISSIONS.LOGISTICS]} />}>
                <Route path="/admin/coverage" element={<AdminCoveragePage />} />
              </Route>
              <Route element={<RequirePermission permission={PERMISSIONS.LOGISTICS} />}>
                <Route path="/logistics" element={<LogisticsHomePage />} />
                <Route path="/logistics/orders" element={<LogisticsOrdersPage />} />
                <Route path="/logistics/pools" element={<LogisticsPoolsPage />} />
                <Route path="/logistics/partners" element={<LogisticsPartnersPage />} />
                <Route path="/logistics/runs" element={<LogisticsRunsPage />} />
                <Route path="/logistics/runs/:id" element={<LogisticsRunDetailPage />} />
                <Route path="/logistics/shipments" element={<LogisticsShipmentsPage />} />
                <Route path="/logistics/shipments/:id" element={<LogisticsShipmentDetailPage />} />
              </Route>
            </Route>
          </Route>
        </Route>

        <Route element={<PublicLayout />}>
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Routes>
    </Suspense>
  );
}
