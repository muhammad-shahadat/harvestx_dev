import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import KeyValueList from '@/components/common/KeyValueList';
import Quantity from '@/components/common/Quantity';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';

const KG = { name_bn: 'কেজি', name_en: 'kg' };

/** How full the district total is. The numbers are the server's text; `Number()` only sets the bar's width. */
function percent(total, threshold) {
  const t = Number(total);
  const limit = Number(threshold);
  if (!Number.isFinite(t) || !Number.isFinite(limit) || limit <= 0) return 0;
  return Math.max(0, Math.min(100, (t / limit) * 100));
}

/** Aggregation progress (buyer only; the server gives it to the buyer). Nothing is shown when it does not apply. */
export default function OrderAggregationCard({ aggregation }) {
  const { t } = useTranslation();
  if (!aggregation?.applies) return null;
  const { shortfall } = aggregation;
  const rows = [
    {
      label: t('orders.aggregation.status'),
      value: aggregation.pool_status
        ? t(`orders.aggregation.pool.${aggregation.pool_status}`, {
            defaultValue: aggregation.pool_status,
          })
        : null,
    },
    {
      label: t('orders.aggregation.deadline'),
      value: aggregation.aggregation_deadline_at ? (
        <DateTime value={aggregation.aggregation_deadline_at} />
      ) : null,
    },
    {
      label: t('orders.aggregation.answerBy'),
      value: shortfall?.answer_by ? <DateTime value={shortfall.answer_by} /> : null,
    },
    {
      label: t('orders.aggregation.waitUntil'),
      value: shortfall?.wait_until ? <DateTime value={shortfall.wait_until} /> : null,
    },
    {
      label: t('orders.aggregation.choice'),
      value: shortfall?.choice
        ? t(`orders.aggregation.choices.${shortfall.choice}`, { defaultValue: shortfall.choice })
        : null,
    },
  ];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('orders.aggregation.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('orders.aggregation.help')}</p>
        {aggregation.threshold_kg !== null && aggregation.total_kg !== null && (
          <div className="space-y-2">
            <Progress
              value={percent(aggregation.total_kg, aggregation.threshold_kg)}
              aria-label={t('orders.aggregation.title')}
            />
            <p className="text-sm">
              <Quantity value={aggregation.total_kg} unit={KG} /> {t('orders.aggregation.of')}{' '}
              <Quantity value={aggregation.threshold_kg} unit={KG} />
            </p>
          </div>
        )}
        {shortfall?.can_choose && (
          <Alert>
            <AlertDescription>{t('orders.aggregation.shortfall')}</AlertDescription>
          </Alert>
        )}
        <KeyValueList items={rows} />
      </CardContent>
    </Card>
  );
}
