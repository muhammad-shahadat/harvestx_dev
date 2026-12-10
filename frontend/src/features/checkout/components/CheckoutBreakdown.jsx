import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import Quantity from '@/components/common/Quantity';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useLang } from '@/hooks/useLang';
import { formatPricePerUnit, pickName } from '@/lib/format';

const hasValue = (v) => v !== null && v !== undefined && v !== '';

/**
 * The price breakdown exactly as the server sent it: the item, then each line of `lines` (item value, delivery charge,
 * service charge, and a discount only when the server sent one), then the total. Nothing is added up here. A delivery
 * charge or total that is still null reads "set after the delivery plan".
 */
export default function CheckoutBreakdown({ checkout }) {
  const { t } = useTranslation();
  const lang = useLang();
  const unitFor = useUnitFor();
  const { item, lines, total_payable: total } = checkout;
  const unit = unitFor(item);
  const crop = pickName({ name_bn: item.crop_name_bn, name_en: item.crop_name_en }, lang);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('checkout.breakdown.title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-1">
          <p className="font-medium">
            {crop}
            {item.variety ? ` · ${item.variety}` : ''}
          </p>
          <p className="text-sm text-muted-foreground">
            <Quantity value={item.quantity} unit={unit} /> ·{' '}
            {formatPricePerUnit(item.unit_price, unit, lang)}
          </p>
        </div>

        <dl className="divide-y border-y">
          {lines.map((line) => (
            <div key={line.code} className="flex items-baseline justify-between gap-4 py-3">
              <dt className="text-sm text-muted-foreground">
                {t(`checkout.breakdown.${line.code}`)}
                {line.promotion?.name ? ` (${line.promotion.name})` : ''}
              </dt>
              <dd>
                {hasValue(line.amount) ? (
                  <Money value={line.amount} />
                ) : (
                  <span className="text-sm text-muted-foreground">
                    {t('checkout.breakdown.afterPlan')}
                  </span>
                )}
              </dd>
            </div>
          ))}
        </dl>

        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-medium">{t('checkout.breakdown.total')}</span>
          {hasValue(total) ? (
            <Money value={total} size="xl" />
          ) : (
            <span className="text-sm text-muted-foreground">{t('checkout.breakdown.afterPlan')}</span>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
