import { Link } from 'react-router';
import { MapPin } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import { Card, CardContent } from '@/components/ui/card';
import { requestStatus } from '@/features/demand/demandRules';
import { requestUnit, useBuyerLabel, useRequestPlace } from '@/features/demand/requestText';
import { useLang } from '@/hooks/useLang';
import { toLocaleDigits, formatDate, pickName } from '@/lib/format';

/**
 * One demand request as a card that links to `to`. The board shows the buyer's business (`showBuyer`); the buyer's own
 * list shows the status and the number of offers (`showOffers`).
 */
export default function DemandRequestCard({ request, to, showBuyer = false, showOffers = false }) {
  const { t } = useTranslation();
  const lang = useLang();
  const place = useRequestPlace();
  const buyerLabel = useBuyerLabel();
  return (
    <li>
      <Card className="transition-colors hover:bg-accent">
        <CardContent className="pt-6">
          <Link to={to} className="block space-y-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="text-lg font-semibold">
                {pickName({ name_bn: request.crop_name_bn, name_en: request.crop_name_en }, lang)}
                {' · '}
                <Quantity value={request.quantity} unit={requestUnit(request)} />
              </h2>
              {showOffers && <StatusBadge kind="demand" value={requestStatus(request)} />}
            </div>
            <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
              <MapPin className="size-4 shrink-0" aria-hidden="true" />
              {place(request)}
            </p>
            <p className="text-sm text-muted-foreground">
              {t('demand.requiredByOn', { date: formatDate(request.required_by, lang) })}
            </p>
            {showBuyer && <p className="text-sm">{buyerLabel(request.buyer)}</p>}
            {showOffers && (
              <p className="text-sm font-medium">
                {t('demand.offerCount', { n: toLocaleDigits(request.offer_count ?? 0, lang) })}
              </p>
            )}
          </Link>
        </CardContent>
      </Card>
    </li>
  );
}
