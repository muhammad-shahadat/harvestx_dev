import { useMemo } from 'react';
import { Link } from 'react-router';
import { Download } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import Timeline from '@/components/common/Timeline';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useAdminRefunds } from '@/features/admin/moneyApi';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useOpenInvoice, useOrderInvoices, useOrderPayments } from '@/features/orders/api';
import { historyActor, historyTitle } from '@/features/orders/orderHistory';
import { useLang } from '@/hooks/useLang';
import { formatDate, formatDateTime, pickName, toLocaleDigits } from '@/lib/format';

const hasValue = (value) => value !== null && value !== undefined && value !== '';

/** One person on the order, with the contact details only staff see. `canOpen` links to the user page. */
function Party({ title, person, business, canOpen }) {
  const { t } = useTranslation();
  return (
    <section className="space-y-1">
      <h3 className="text-sm font-semibold">{title}</h3>
      <p className="flex flex-wrap items-center gap-2">
        {canOpen ? (
          <Link to={`/admin/users/${person.id}`} className="font-medium text-primary underline-offset-4 hover:underline">
            {person.full_name}
          </Link>
        ) : (
          <span className="font-medium">{person.full_name}</span>
        )}
        <StatusBadge kind="account" value={person.account_status} />
      </p>
      {business && <p className="text-sm text-muted-foreground">{business}</p>}
      <p className="break-all text-sm">{person.email}</p>
      {person.mobile_number && <p className="text-sm">{person.mobile_number}</p>}
      <p className="text-sm text-muted-foreground">{t(`adminMoney.orders.roles.${person.role}`, { defaultValue: person.role })}</p>
    </section>
  );
}

export function OrderPartiesCard({ order, canOpenUsers }) {
  const { t } = useTranslation();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('adminMoney.orders.parties')}</CardTitle>
      </CardHeader>
      <CardContent className="grid gap-6 sm:grid-cols-2">
        <Party title={t('adminMoney.orders.buyer')} person={order.buyer} business={order.buyer_business_name} canOpen={canOpenUsers} />
        <Party title={t('adminMoney.orders.farmer')} person={order.farmer} canOpen={canOpenUsers} />
      </CardContent>
    </Card>
  );
}

/** The current terms and every amount, as the server sent them. */
export function OrderTermsCard({ order }) {
  const { t } = useTranslation();
  const lang = useLang();
  const snapshot = order.snapshots?.find((s) => s.is_current) ?? order.snapshots?.[0];
  if (!snapshot) return null;
  const address = snapshot.delivery_address ?? {};
  const place = [pickName({ name_bn: address.upazila_name_bn, name_en: address.upazila_name_en }, lang), pickName({ name_bn: address.district_name_bn, name_en: address.district_name_en }, lang)]
    .filter(Boolean)
    .join(', ');
  const plan = order.delivery_plan;
  const windowText = (start, end) =>
    [start, end].filter(Boolean).map((value) => formatDateTime(value, lang)).join(' – ') || null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex flex-wrap items-center justify-between gap-2 text-lg">
          {t('adminMoney.orders.terms')}
          <Badge variant="neutral">{t('adminMoney.orders.version', { n: toLocaleDigits(snapshot.version, lang) })}</Badge>
        </CardTitle>
      </CardHeader>
      <CardContent>
        <KeyValueList
          items={[
            { label: t('orders.detail.crop'), value: pickName({ name_bn: snapshot.crop_name_bn, name_en: snapshot.crop_name_en }, lang) },
            { label: t('orders.detail.quantity'), value: <Quantity value={snapshot.quantity} unit={snapshot.unit_code} /> },
            { label: t('orders.detail.unitPrice'), value: <PricePerUnit value={snapshot.unit_price} unit={snapshot.unit_code} /> },
            { label: t('orders.detail.subtotal'), value: <Money value={snapshot.subtotal} /> },
            { label: t('orders.detail.platformCharge'), value: hasValue(snapshot.platform_charge) ? <Money value={snapshot.platform_charge} /> : null },
            { label: t('orders.detail.deliveryCharge'), value: hasValue(snapshot.delivery_charge) ? <Money value={snapshot.delivery_charge} /> : null },
            { label: t('orders.detail.discount'), value: hasValue(snapshot.discount) ? <Money value={snapshot.discount} /> : null },
            { label: t('orders.detail.total'), value: hasValue(snapshot.total_payable) ? <Money value={snapshot.total_payable} size="lg" /> : t('orders.card.totalPending') },
            { label: t('orders.detail.refunded'), value: hasValue(order.refund_total) && Number(order.refund_total) > 0 ? <Money value={order.refund_total} /> : null },
            { label: t('adminMoney.orders.payoutState'), value: order.payout_state },
            { label: t('orders.detail.deliveryDate'), value: hasValue(snapshot.requested_delivery_date) ? formatDate(snapshot.requested_delivery_date, lang) : null },
            { label: t('orders.detail.place'), value: place },
            { label: t('orders.detail.addressLine'), value: address.address_line },
            { label: t('orders.detail.landmark'), value: address.landmark },
            { label: t('orders.detail.pickupWindow'), value: windowText(plan?.pickup_window_start, plan?.pickup_window_end) },
            { label: t('orders.detail.deliveryWindow'), value: windowText(plan?.delivery_window_start, plan?.delivery_window_end) },
            { label: t('orders.detail.note'), value: order.buyer_note },
          ]}
        />
      </CardContent>
    </Card>
  );
}

/** The whole status history (it comes with the order), newest first. */
export function OrderOversightHistory({ history }) {
  const { t } = useTranslation();
  const items = useMemo(
    () =>
      (history ?? [])
        .map((item) => {
          const actor = historyActor(item, t);
          return {
            id: item.id,
            title: historyTitle(item, t),
            description: [actor && t('orders.history.by', { who: actor }), item.reason].filter(Boolean).join(' · '),
            at: item.created_at,
          };
        })
        .reverse(),
    [history, t],
  );
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.history.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <Timeline items={items} empty={<p className="text-sm text-muted-foreground">{t('orders.history.empty')}</p>} />
      </CardContent>
    </Card>
  );
}

/** A titled block: skeleton, error, "none" line or the rows. */
function Block({ title, query, empty, children }) {
  const items = query.data?.items ?? [];
  let body;
  if (query.isPending) body = <Skeleton className="h-16 w-full" />;
  else if (query.isError) body = <ErrorState error={query.error} onRetry={query.refetch} />;
  else if (items.length === 0) body = <p className="text-sm text-muted-foreground">{empty}</p>;
  else body = <ul className="divide-y rounded-md border">{children(items)}</ul>;
  return (
    <section className="space-y-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      {body}
    </section>
  );
}

/** Payment attempts and invoices (reconciliation staff) and refunds (refunds staff): each block only for who may read it. */
export function OrderMoneyCard({ orderId, canReconcile, canRefund }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const payments = useOrderPayments(orderId, canReconcile);
  const invoices = useOrderInvoices(orderId, canReconcile);
  const refunds = useAdminRefunds({ order_id: orderId, limit: 100 }, canRefund);
  const open = useOpenInvoice();
  if (!canReconcile && !canRefund) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('adminMoney.orders.money')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {canReconcile && (
          <>
            <Block title={t('orders.payments.attempts')} query={payments} empty={t('orders.payments.noAttempts')}>
              {(items) =>
                items.map((payment) => (
                  <li key={payment.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="space-y-1">
                      <p className="font-medium">{t('orders.payments.attempt', { n: toLocaleDigits(payment.attempt_no, lang) })}</p>
                      <p className="break-all text-xs text-muted-foreground">{payment.merchant_ref}</p>
                      <p className="text-sm text-muted-foreground">
                        <DateTime value={payment.initiated_at} />
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {payment.is_late && <Badge variant="warning">{t('orders.payments.late')}</Badge>}
                      <StatusBadge kind="paymentTxn" value={payment.status} />
                      <Money value={payment.amount} />
                    </div>
                  </li>
                ))
              }
            </Block>
            <Block title={t('orders.payments.documents')} query={invoices} empty={t('orders.payments.noDocuments')}>
              {(items) =>
                items.map((invoice) => {
                  const opening = open.isPending && open.variables === invoice.id;
                  return (
                    <li key={invoice.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                      <div className="space-y-1">
                        <p className="font-medium">
                          {t(`orders.payments.kind.${invoice.kind}`, { defaultValue: invoice.kind })}{' '}
                          <span className="font-normal text-muted-foreground">{invoice.document_number}</span>
                        </p>
                        <p className="text-sm text-muted-foreground">
                          <DateTime value={invoice.issued_at} />
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-3">
                        <Money value={invoice.amounts?.amount_paid} />
                        <LoadingButton
                          type="button"
                          variant="outline"
                          className="h-11"
                          pending={opening}
                          disabled={open.isPending}
                          onClick={() => open.mutate(invoice.id, { onError: (err) => toast.error(errorMessage(err)) })}
                        >
                          <Download className="size-4" aria-hidden="true" />
                          {t('orders.payments.open')}
                        </LoadingButton>
                      </div>
                    </li>
                  );
                })
              }
            </Block>
          </>
        )}
        {canRefund && (
          <Block title={t('orders.payments.refunds')} query={refunds} empty={t('orders.payments.noRefunds')}>
            {(items) =>
              items.map((refund) => (
                <li key={refund.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="space-y-1">
                    <p className="text-sm text-muted-foreground">
                      <DateTime value={refund.created_at} />
                    </p>
                    <p className="text-sm">{t(`adminMoney.refunds.categories.${refund.category}`, { defaultValue: refund.category })}</p>
                    {refund.reason && <p className="text-sm">{refund.reason}</p>}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge kind="refund" value={refund.status} />
                    <Money value={refund.amount} />
                  </div>
                </li>
              ))
            }
          </Block>
        )}
      </CardContent>
    </Card>
  );
}
