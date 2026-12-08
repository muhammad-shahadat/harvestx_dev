import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import Money from '@/components/common/Money';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { nextStep } from '@/features/orders/nextStep';
import { useLang } from '@/hooks/useLang';
import { formatDate, formatDateTime } from '@/lib/format';

const hasValue = (value) => value !== null && value !== undefined && value !== '';

/** Where the order stands in words, and the deadlines the server set. Dates are the server's, shown in Dhaka time. */
export function OrderStatusCard({ order }) {
  const { t } = useTranslation();
  const lang = useLang();
  const step = nextStep(order);
  const line = t(step.key, {
    date: step.deadline ? formatDateTime(step.deadline, lang) : '',
    defaultValue: '',
  });
  const deadlines = [
    {
      label: t('orders.detail.deadlines.acceptance'),
      value: order.order_status === 'requested' ? order.acceptance_deadline_at : null,
    },
    {
      label: t('orders.detail.deadlines.changeConfirm'),
      value: order.order_status === 'changes_proposed' ? order.change_confirm_deadline_at : null,
    },
    {
      label: t('orders.detail.deadlines.aggregation'),
      value: order.order_status === 'awaiting_aggregation' ? order.aggregation_deadline_at : null,
    },
    {
      label: t('orders.detail.deadlines.payment'),
      value: order.order_status === 'awaiting_payment' ? order.payment_deadline_at : null,
    },
    { label: t('orders.detail.deadlines.inspection'), value: order.inspection_ends_at },
  ]
    .filter((row) => hasValue(row.value))
    .map((row) => ({ label: row.label, value: <DateTime value={row.value} /> }));

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.detail.status')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {line && <p className="font-medium">{line}</p>}
        {deadlines.length > 0 && <KeyValueList items={deadlines} />}
      </CardContent>
    </Card>
  );
}

/**
 * Item and price. Every amount is the server's string. The buyer sees the charges and the total (null until the delivery
 * plan is set); the farmer sees the item value only.
 */
export function OrderItemsCard({ order, crop, unit }) {
  const { t } = useTranslation();
  const isBuyer = order.my_role === 'buyer';
  const rows = [
    { label: t('orders.detail.crop'), value: crop },
    { label: t('orders.detail.quantity'), value: <Quantity value={order.quantity} unit={unit} /> },
    {
      label: t('orders.detail.unitPrice'),
      value: <PricePerUnit value={order.unit_price} unit={unit} />,
    },
    { label: t('orders.detail.subtotal'), value: <Money value={order.subtotal} /> },
  ];
  if (isBuyer) {
    rows.push(
      {
        label: t('orders.detail.platformCharge'),
        value: hasValue(order.platform_charge) ? <Money value={order.platform_charge} /> : null,
      },
      {
        label: t('orders.detail.deliveryCharge'),
        value: hasValue(order.delivery_charge) ? (
          <Money value={order.delivery_charge} />
        ) : (
          t('orders.card.totalPending')
        ),
      },
      {
        label: t('orders.detail.discount'),
        value: hasValue(order.discount) ? <Money value={order.discount} /> : null,
      },
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.detail.items')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <KeyValueList items={rows} />
        {isBuyer && (
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-t pt-3">
            <span className="font-medium">{t('orders.detail.total')}</span>
            {hasValue(order.total_payable) ? (
              <Money value={order.total_payable} size="xl" />
            ) : (
              <span className="text-sm text-muted-foreground">{t('orders.card.totalPending')}</span>
            )}
          </div>
        )}
        {hasValue(order.refund_total) && Number(order.refund_total) > 0 && (
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm text-muted-foreground">{t('orders.detail.refunded')}</span>
            <Money value={order.refund_total} />
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function windowText(start, end, lang) {
  if (!start && !end) return null;
  return [start, end]
    .filter(Boolean)
    .map((value) => formatDateTime(value, lang))
    .join(' – ');
}

/**
 * Delivery. The buyer sees the address they gave, the delivery charge and the delivery window; the farmer sees the
 * district and upazila and the pickup window.
 */
export function OrderDeliveryCard({ order }) {
  const { t } = useTranslation();
  const lang = useLang();
  const isBuyer = order.my_role === 'buyer';
  const address = order.delivery_address ?? {};
  const place = [
    lang === 'en' ? address.upazila_name_en : address.upazila_name_bn,
    lang === 'en' ? address.district_name_en : address.district_name_bn,
  ]
    .filter(Boolean)
    .join(', ');
  const plan = order.delivery_plan;
  const windowStart = isBuyer ? plan?.delivery_window_start : plan?.pickup_window_start;
  const windowEnd = isBuyer ? plan?.delivery_window_end : plan?.pickup_window_end;

  const rows = [
    {
      label: t('orders.detail.deliveryDate'),
      value: hasValue(order.requested_delivery_date)
        ? formatDate(order.requested_delivery_date, lang)
        : null,
    },
    { label: t('orders.detail.place'), value: place },
    { label: t('orders.detail.addressLine'), value: isBuyer ? address.address_line : null },
    { label: t('orders.detail.landmark'), value: isBuyer ? address.landmark : null },
    {
      label: isBuyer ? t('orders.detail.deliveryWindow') : t('orders.detail.pickupWindow'),
      value: windowText(windowStart, windowEnd, lang) ?? (
        <span className="text-muted-foreground">{t('orders.detail.notPlanned')}</span>
      ),
    },
    { label: t('orders.detail.note'), value: order.buyer_note },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.detail.delivery')}</CardTitle>
      </CardHeader>
      <CardContent>
        <KeyValueList items={rows} />
      </CardContent>
    </Card>
  );
}
