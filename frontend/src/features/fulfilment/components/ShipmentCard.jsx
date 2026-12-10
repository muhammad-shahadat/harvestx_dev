import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import Money from '@/components/common/Money';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import Timeline from '@/components/common/Timeline';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useOrderShipment } from '@/features/fulfilment/api';
import { adjustmentOutcome } from '@/features/fulfilment/pickupRecord';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useOrderPickupRecord } from '@/features/orders/api';
import { useLang } from '@/hooks/useLang';
import { ROLES } from '@/lib/constants';
import { formatDateTime, toLocaleDigits } from '@/lib/format';

const windowText = (start, end, lang) =>
  [start, end]
    .filter(Boolean)
    .map((value) => formatDateTime(value, lang))
    .join(' – ');

/** What the farmer's and the buyer's cards share: the pickup record, read only. */
function PickupRecord({ order, data }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unitFor = useUnitFor();
  const record = data.pickup_record;
  const adjustment = data.quantity_adjustment;
  const unit = unitFor({ unit_code: data.unit_code });
  const isBuyer = order.my_role === ROLES.BUYER;
  const outcome = adjustmentOutcome(adjustment);

  if (!record) {
    return <p className="text-sm text-muted-foreground">{t('fulfilment.record.none')}</p>;
  }

  // Money on an adjustment is the buyer's own: the farmer's page shows an order's item value only.
  const rows = [
    { label: t('fulfilment.record.pickedUpAt'), value: <DateTime value={record.picked_up_at} /> },
    {
      label: t('fulfilment.record.packages'),
      value: toLocaleDigits(record.package_count, lang),
    },
    {
      label: t('fulfilment.record.actual'),
      value: <Quantity value={record.actual_quantity} unit={unit} />,
    },
    { label: t('fulfilment.record.grade'), value: record.operator_grade },
    {
      label: t('fulfilment.record.acknowledged'),
      value: record.farmer_acknowledged ? t('common.yes') : t('common.no'),
    },
  ];
  if (adjustment) {
    rows.push(
      {
        label: t('fulfilment.record.ordered'),
        value: <Quantity value={adjustment.ordered_qty} unit={unit} />,
      },
      {
        label: t('fulfilment.record.result'),
        value: (
          <span>
            {t(`fulfilment.record.outcome.${outcome}`)}
            {isBuyer && outcome === 'excessApproved' && adjustment.extra_charge && (
              <>
                {' '}
                <Money value={adjustment.extra_charge} />
              </>
            )}
          </span>
        ),
      },
    );
  }

  return (
    <div className="space-y-2">
      <h3 className="text-sm font-semibold">{t('fulfilment.record.title')}</h3>
      <KeyValueList items={rows} />
    </div>
  );
}

/**
 * The delivery card of the order page, for either party: the schedule, the shipment's status and events (a
 * `Timeline`, newest first) and the pickup record. It is read only and holds no partner, operator or counterpart
 * contact: the server sends none, and none is asked for here. `order` is GET /orders/:id.
 */
export default function ShipmentCard({ order }) {
  const { t } = useTranslation();
  const lang = useLang();
  const shipmentQuery = useOrderShipment(order.id);
  const recordQuery = useOrderPickupRecord(order.id, true);
  const shipment = shipmentQuery.data;

  // The server sends the events oldest first; the timeline shows the latest on top.
  const events = useMemo(
    () =>
      [...(shipment?.events ?? [])].reverse().map((event) => ({
        id: event.id,
        title: t(`status.shipment.${event.status}`, { defaultValue: event.status }),
        description: event.reason,
        at: event.occurred_at,
      })),
    [shipment, t],
  );

  let body;
  if (shipmentQuery.isPending) {
    body = <Skeleton className="h-32 w-full" />;
  } else if (shipmentQuery.isError) {
    body = <ErrorState error={shipmentQuery.error} onRetry={shipmentQuery.refetch} />;
  } else {
    const schedule = shipment.schedule;
    const scheduleText = windowText(
      schedule?.pickup_window_start ?? schedule?.delivery_window_start,
      schedule?.pickup_window_end ?? schedule?.delivery_window_end,
      lang,
    );
    const isBuyer = shipment.my_role === ROLES.BUYER;
    const rows = [
      {
        label: isBuyer ? t('orders.detail.deliveryWindow') : t('orders.detail.pickupWindow'),
        value: scheduleText || <span className="text-muted-foreground">{t('orders.detail.notPlanned')}</span>,
      },
      {
        label: t('fulfilment.shipment.status'),
        value: shipment.shipment ? (
          <StatusBadge kind="shipment" value={shipment.shipment.status} />
        ) : (
          <span className="text-muted-foreground">{t('fulfilment.shipment.notAssigned')}</span>
        ),
      },
      {
        label: t('fulfilment.shipment.failedAttempts'),
        value:
          shipment.shipment?.failed_attempts > 0
            ? toLocaleDigits(shipment.shipment.failed_attempts, lang)
            : null,
      },
      {
        label: t('fulfilment.shipment.deliveredAt'),
        value: shipment.shipment?.delivered_at ? <DateTime value={shipment.shipment.delivered_at} /> : null,
      },
    ];
    body = (
      <>
        <KeyValueList items={rows} />
        <div className="space-y-2">
          <h3 className="text-sm font-semibold">{t('fulfilment.shipment.events')}</h3>
          <Timeline
            items={events}
            empty={<p className="text-sm text-muted-foreground">{t('fulfilment.shipment.noEvents')}</p>}
          />
        </div>
      </>
    );
  }

  let record = null;
  if (recordQuery.isPending) {
    record = <Skeleton className="h-24 w-full" />;
  } else if (recordQuery.isError) {
    record = <ErrorState error={recordQuery.error} onRetry={recordQuery.refetch} />;
  } else {
    record = <PickupRecord order={order} data={recordQuery.data} />;
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('fulfilment.shipment.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-5">
        {body}
        {record}
      </CardContent>
    </Card>
  );
}
