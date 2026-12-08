import { Link } from 'react-router';
import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Card } from '@/components/ui/card';
import VerifiedFarmerBadge from '@/features/browse/components/VerifiedFarmerBadge';
import { partyName } from '@/features/chat/messages';
import { nextStep } from '@/features/orders/nextStep';
import { useLang } from '@/hooks/useLang';
import { formatDate, formatDateTime, pickName } from '@/lib/format';

/**
 * One order of /orders. The buyer sees the total to pay ("set after the delivery plan" while the server has none);
 * the farmer sees the item value (`subtotal`) and never a total. Every amount is the server's string.
 */
export default function OrderCard({ order, unit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const isBuyer = order.my_role === 'buyer';
  const crop = pickName({ name_bn: order.crop_name_bn, name_en: order.crop_name_en }, lang);
  const step = nextStep(order);

  return (
    <li>
      <Card className="transition-colors hover:bg-accent">
        <Link to={`/orders/${order.id}`} className="block space-y-3 p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0 space-y-1">
              <p className="text-sm text-muted-foreground">
                {t('orders.card.number')}{' '}
                <span className="tabular-nums text-foreground">{order.order_number}</span>
              </p>
              <h2 className="text-lg font-semibold">{crop}</h2>
            </div>
            <div className="flex flex-wrap gap-2">
              <StatusBadge kind="order" value={order.order_status} />
              <StatusBadge kind="payment" value={order.payment_status} />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
            <span className="text-muted-foreground">
              {isBuyer ? t('orders.card.farmer') : t('orders.card.buyer')}:
            </span>
            <span className="font-medium">{partyName(order.counterpart)}</span>
            <VerifiedFarmerBadge show={order.counterpart?.is_verified_farmer} />
          </div>

          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="text-sm">
              <Quantity value={order.quantity} unit={unit} /> ·{' '}
              <PricePerUnit value={order.unit_price} unit={unit} />
            </p>
            <p className="text-sm">
              {isBuyer ? (
                <>
                  <span className="text-muted-foreground">{t('orders.card.total')}: </span>
                  {order.total_payable === null || order.total_payable === undefined ? (
                    <span className="text-muted-foreground">{t('orders.card.totalPending')}</span>
                  ) : (
                    <Money value={order.total_payable} size="lg" />
                  )}
                </>
              ) : (
                <>
                  <span className="text-muted-foreground">{t('orders.card.itemValue')}: </span>
                  <Money value={order.subtotal} size="lg" />
                </>
              )}
            </p>
          </div>

          <p className="text-sm text-muted-foreground">
            {t('orders.card.deliveryDate')}: {formatDate(order.requested_delivery_date, lang)}
          </p>
          <p className="text-sm font-medium">
            {t(step.key, {
              date: step.deadline ? formatDateTime(step.deadline, lang) : '',
              defaultValue: '',
            })}
          </p>
        </Link>
      </Card>
    </li>
  );
}
