import { useEffect, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Hourglass } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import DateTime from '@/components/common/DateTime';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { countdownUnits, remainingTime } from '@/features/fulfilment/deliveryDecisions';
import { orderKeys } from '@/features/orders/api';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits } from '@/lib/format';

/** The current time in ms, renewed every second while `active`. */
function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  return now;
}

/**
 * The inspection period after delivery: a countdown to `inspection_ends_at`, and what happens at the end. The buttons
 * are in the action panel (accept, report a problem). When the time runs out the order is read once more, since the
 * server accepts the delivery by itself.
 */
export default function InspectionCard({ order }) {
  const { t } = useTranslation();
  const lang = useLang();
  const queryClient = useQueryClient();
  const endsAt = order.inspection_ends_at;
  const now = useNow(Boolean(endsAt));
  const parts = endsAt ? remainingTime(endsAt, now) : null;
  const expired = parts?.expired === true;
  const reread = useRef(false);

  useEffect(() => {
    if (expired && !reread.current) {
      reread.current = true;
      queryClient.invalidateQueries({ queryKey: orderKeys.all });
    }
  }, [expired, queryClient]);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Hourglass className="size-5" aria-hidden="true" />
          {t('fulfilment.inspection.title')}
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">{t('fulfilment.inspection.help')}</p>
        {parts && !expired && (
          <p className="text-2xl font-semibold tabular-nums" role="timer" aria-live="off">
            {countdownUnits(parts)
              .map(([unit, value]) =>
                t(`fulfilment.inspection.units.${unit}`, { count: toLocaleDigits(value, lang) }),
              )
              .join(' ')}
          </p>
        )}
        {expired && <p className="font-medium">{t('fulfilment.inspection.ended')}</p>}
        {endsAt && (
          <p className="text-sm text-muted-foreground">
            {t('fulfilment.inspection.endsAt')} <DateTime value={endsAt} />
          </p>
        )}
        <p className="text-sm text-muted-foreground">{t('fulfilment.inspection.auto')}</p>
      </CardContent>
    </Card>
  );
}
