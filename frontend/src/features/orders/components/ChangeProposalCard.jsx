import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useLang } from '@/hooks/useLang';
import { formatDate } from '@/lib/format';

const hasValue = (value) => value !== null && value !== undefined && value !== '';

/** One term: what it is now and what is proposed, side by side. A term the farmer left alone says "No change". */
function Term({ label, now, proposed }) {
  const { t } = useTranslation();
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-medium">{label}</p>
      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-md bg-muted p-3">
          <p className="text-xs text-muted-foreground">{t('orders.change.now')}</p>
          <p className="break-words">{now}</p>
        </div>
        <div
          className={
            proposed
              ? 'rounded-md border border-warning/30 bg-warning-bg p-3'
              : 'rounded-md border border-dashed p-3'
          }
        >
          <p className="text-xs text-muted-foreground">{t('orders.change.proposed')}</p>
          <p className="break-words font-medium">
            {proposed ?? <span className="text-muted-foreground">{t('orders.change.same')}</span>}
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The farmer's change proposal on an order (`pending_change` from GET /orders/:id), shown to both parties: the current
 * quantity, price and delivery date next to the proposed ones, and the time the buyer has to answer. The server sends
 * only the terms that differ (the others are null). Nothing is added up here: the new totals come from the server after
 * the buyer confirms. The answer buttons are in the action panel.
 */
export default function ChangeProposalCard({ order, unit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const change = order.pending_change;
  if (!change) return null;
  const isBuyer = order.my_role === 'buyer';

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.change.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-muted-foreground">
          {t(isBuyer ? 'orders.change.helpBuyer' : 'orders.change.helpFarmer')}
        </p>
        <Term
          label={t('orders.detail.quantity')}
          now={<Quantity value={order.quantity} unit={unit} />}
          proposed={
            hasValue(change.quantity) ? <Quantity value={change.quantity} unit={unit} /> : null
          }
        />
        <Term
          label={t('orders.detail.unitPrice')}
          now={<PricePerUnit value={order.unit_price} unit={unit} />}
          proposed={
            hasValue(change.unit_price) ? (
              <PricePerUnit value={change.unit_price} unit={unit} />
            ) : null
          }
        />
        <Term
          label={t('orders.detail.deliveryDate')}
          now={formatDate(order.requested_delivery_date, lang)}
          proposed={hasValue(change.delivery_date) ? formatDate(change.delivery_date, lang) : null}
        />
        {change.deadline_at && (
          <p className="text-sm">
            <span className="text-muted-foreground">{t('orders.change.deadline')}:</span>{' '}
            <DateTime value={change.deadline_at} />
          </p>
        )}
      </CardContent>
    </Card>
  );
}
