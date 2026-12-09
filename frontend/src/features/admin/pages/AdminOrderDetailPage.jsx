import { useState } from 'react';
import { useParams } from 'react-router';
import { Ban } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import AdminCancelOrderDialog from '@/features/admin/components/money/AdminCancelOrderDialog';
import {
  OrderMoneyCard,
  OrderOversightHistory,
  OrderPartiesCard,
  OrderTermsCard,
} from '@/features/admin/components/money/AdminOrderSections';
import { useAdminOrder } from '@/features/admin/moneyApi';
import { ORDER_ENDED, partyRestricted } from '@/features/admin/moneySchemas';
import { useAccess } from '@/features/auth/useAccess';
import SettlementCard from '@/features/payouts/components/SettlementCard';
import { PERMISSIONS } from '@/lib/constants';
import { isApiError } from '@/lib/errors';

/**
 * /admin/orders/:id: the oversight view. Everything comes from the server; what each block shows depends on the
 * staff member's permissions (payments and invoices: reconciliation, refunds: refunds, settlement: payouts, cancel:
 * user_management). The server enforces them; hiding is only for the screen.
 */
export default function AdminOrderDetailPage() {
  const { t } = useTranslation();
  const { id } = useParams();
  const { can } = useAccess();
  const order = useAdminOrder(id);
  const [cancelOpen, setCancelOpen] = useState(false);

  if (order.isPending) return <PageSkeleton />;
  if (order.isError) {
    return isApiError(order.error) && order.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={order.error} onRetry={order.refetch} />
    );
  }

  const data = order.data;
  const canCancel = can(PERMISSIONS.USER_MANAGEMENT) && partyRestricted(data) && !ORDER_ENDED.includes(data.order_status);
  const snapshot = data.snapshots?.find((s) => s.is_current) ?? data.snapshots?.[0];

  return (
    <div className="space-y-6">
      <PageHeader
        title={t('adminMoney.orders.detailTitle', { number: data.order_number })}
        backTo="/admin/orders"
        badge={
          <span className="flex flex-wrap gap-1">
            <StatusBadge kind="order" value={data.order_status} />
            <StatusBadge kind="payment" value={data.payment_status} />
            <StatusBadge kind="delivery" value={data.delivery_status} />
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <OrderPartiesCard order={data} canOpenUsers={can(PERMISSIONS.USER_MANAGEMENT)} />
          <OrderTermsCard order={data} />
          <OrderMoneyCard
            orderId={data.id}
            canReconcile={can(PERMISSIONS.RECONCILIATION)}
            canRefund={can(PERMISSIONS.REFUNDS)}
          />
          {can(PERMISSIONS.PAYOUTS) && <SettlementCard order={{ ...data, my_role: 'admin' }} unit={snapshot?.unit_code} />}
          <OrderOversightHistory history={data.history} />
        </div>
        <aside className="lg:self-start">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('adminMoney.orders.actions')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              {canCancel ? (
                <div className="space-y-2">
                  <p className="text-sm text-muted-foreground">{t('adminMoney.orders.cancelHelp')}</p>
                  <Button variant="destructive" className="h-11 w-full" onClick={() => setCancelOpen(true)}>
                    <Ban className="size-5" aria-hidden="true" />
                    {t('adminMoney.orders.cancel')}
                  </Button>
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">{t('adminMoney.orders.noActions')}</p>
              )}
            </CardContent>
          </Card>
        </aside>
      </div>
      {canCancel && (
        <AdminCancelOrderDialog
          open={cancelOpen}
          onOpenChange={setCancelOpen}
          order={data}
        />
      )}
    </div>
  );
}
