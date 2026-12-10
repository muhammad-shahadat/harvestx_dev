import { Contact, Route as RouteIcon, Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import Money from '@/components/common/Money';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { CropQuantity, Place } from '@/features/logistics/components/LogisticsParts';

/**
 * One order waiting for operations staff. `stage` is `awaiting_plan` (price and schedule it) or `awaiting_assignment`
 * (paid, waiting for a run). The farmer's pickup details come with the row; phone numbers are not on it, they open in the
 * contacts sheet.
 */
export default function LogisticsOrderCard({ order, stage, onPlan, onContacts, onAssign }) {
  const { t } = useTranslation();
  const plan = order.delivery_plan;
  return (
    <Card>
      <CardContent className="space-y-3 py-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">{order.order_number}</p>
            <CropQuantity row={order} className="text-sm" />
          </div>
          <div className="flex flex-wrap gap-2">
            <StatusBadge kind="order" value={order.order_status} />
            <StatusBadge kind="payment" value={order.payment_status} />
          </div>
        </div>

        <dl className="grid gap-2 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">{t('logistics.orders.from')}</dt>
            <dd>
              <Place place={order.origin} />
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">{t('logistics.orders.to')}</dt>
            <dd>
              <Place place={order.destination} />
            </dd>
          </div>
          {stage === 'awaiting_plan' && order.payment_deadline_at && (
            <div>
              <dt className="text-muted-foreground">{t('logistics.orders.payBy')}</dt>
              <dd>
                <DateTime value={order.payment_deadline_at} />
              </dd>
            </div>
          )}
          {stage === 'awaiting_plan' &&
            !order.payment_deadline_at &&
            order.aggregation_deadline_at && (
              <div>
                <dt className="text-muted-foreground">{t('logistics.orders.aggregationBy')}</dt>
                <dd>
                  <DateTime value={order.aggregation_deadline_at} />
                </dd>
              </div>
            )}
          {stage === 'awaiting_assignment' && order.paid_at && (
            <div>
              <dt className="text-muted-foreground">{t('logistics.orders.paidAt')}</dt>
              <dd>
                <DateTime value={order.paid_at} />
              </dd>
            </div>
          )}
          {order.pickup_preparation?.pickup_location && (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">{t('logistics.orders.pickupPlace')}</dt>
              <dd>{order.pickup_preparation.pickup_location}</dd>
            </div>
          )}
          {order.pickup_preparation && (
            <div>
              <dt className="text-muted-foreground">{t('logistics.orders.readiness')}</dt>
              <dd>
                {order.pickup_preparation.ready_at
                  ? t('logistics.orders.ready')
                  : t('logistics.orders.notReady')}
              </dd>
            </div>
          )}
          {plan && (
            <>
              <div>
                <dt className="text-muted-foreground">{t('logistics.orders.charge')}</dt>
                <dd>
                  <Money value={plan.delivery_charge} />
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('logistics.orders.pickupWindow')}</dt>
                <dd>
                  <DateTime value={plan.pickup_window_start} /> –{' '}
                  <DateTime value={plan.pickup_window_end} />
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">{t('logistics.orders.deliveryWindow')}</dt>
                <dd>
                  <DateTime value={plan.delivery_window_start} /> –{' '}
                  <DateTime value={plan.delivery_window_end} />
                </dd>
              </div>
            </>
          )}
          {stage === 'awaiting_plan' && order.route && (
            <div>
              <dt className="text-muted-foreground">{t('logistics.plan.feeGuide')}</dt>
              <dd>
                <Money value={order.route.base_fee} />
              </dd>
            </div>
          )}
        </dl>

        <div className="flex flex-wrap gap-2 pt-1">
          {stage === 'awaiting_plan' && (
            <Button className="h-11" onClick={() => onPlan(order)}>
              <RouteIcon className="size-5" aria-hidden="true" />
              {t('logistics.orders.setPlan')}
            </Button>
          )}
          {stage === 'awaiting_assignment' && (
            <Button className="h-11" onClick={() => onAssign(order)}>
              <Truck className="size-5" aria-hidden="true" />
              {t('logistics.orders.addToRun')}
            </Button>
          )}
          <Button variant="outline" className="h-11" onClick={() => onContacts(order)}>
            <Contact className="size-5" aria-hidden="true" />
            {t('logistics.orders.contacts')}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
