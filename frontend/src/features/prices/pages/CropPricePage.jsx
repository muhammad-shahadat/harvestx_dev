import { useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from 'recharts';
import { useTranslation } from 'react-i18next';
import ChartCard from '@/components/common/ChartCard';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import Money from '@/components/common/Money';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { ChartTooltip, ChartTooltipContent } from '@/components/ui/chart';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { placeOf } from '@/features/browse/listingFields';
import PriceFigure from '@/features/prices/components/PriceFigure';
import { useCropPriceGap } from '@/features/prices/api';
import { isValidQuantity } from '@/features/prices/quantity';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useLang } from '@/hooks/useLang';
import { isApiError } from '@/lib/errors';
import { formatDate, formatPricePerUnit, pickName } from '@/lib/format';

const BARS = [
  { key: 'farm_gate', label: 'prices.farmGate', color: 'var(--chart-2)' },
  { key: 'dhaka_retail', label: 'prices.dhakaRetail', color: 'var(--chart-4)' },
  { key: 'harvestx', label: 'prices.harvestx', color: 'var(--chart-1)' },
];

const ASSUMPTION_KEYS = [
  'weight_deduction_pct',
  'traditional_commission_pct',
  'traditional_transport_per_kg',
  'harvestx_commission_pct',
  'default_sample_kg',
];

function EarningsColumn({ title, rows }) {
  return (
    <div className="space-y-1">
      <h3 className="font-medium">{title}</h3>
      <KeyValueList items={rows} />
    </div>
  );
}

/** /prices/:cropId: the three per-kg prices as a bar chart, plus the server's earnings estimate for a quantity. */
export default function CropPricePage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { cropId } = useParams();
  const [params, setParams] = useSearchParams();
  const urlQuantity = params.get('quantity_kg') ?? '';
  const [text, setText] = useState(urlQuantity);
  const debounced = useDebouncedValue(text, 400).trim();
  const valid = debounced === '' || isValidQuantity(debounced);
  const sent = debounced !== '' && valid ? debounced : null;
  const gap = useCropPriceGap(cropId, sent);

  useEffect(() => {
    if (!valid || debounced === urlQuantity) return;
    const copy = new URLSearchParams(params);
    if (debounced) copy.set('quantity_kg', debounced);
    else copy.delete('quantity_kg');
    setParams(copy, { replace: true });
    // Only the debounced text should write to the URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced, valid]);

  if (gap.isPending) return <PageSkeleton />;
  if (gap.isError) {
    if (isApiError(gap.error) && gap.error.status === 404) return <NotFoundState />;
    return <ErrorState error={gap.error} onRetry={gap.refetch} />;
  }

  const data = gap.data;
  const unit = t('browse.kg');
  const chartData = BARS.filter((bar) => data[bar.key]?.price_per_kg != null).map((bar) => ({
    name: t(bar.label),
    // Drawing only: the text shows the server's string.
    value: Number(data[bar.key].price_per_kg),
    text: formatPricePerUnit(data[bar.key].price_per_kg, unit, lang),
    fill: bar.color,
  }));
  const config = { value: { label: t('prices.perKg') } };
  const earnings = data.earnings;
  const money = (value) => <Money value={value} />;

  return (
    <div className="space-y-6">
      <PageHeader
        title={pickName(placeOf(data, 'crop'), lang)}
        subtitle={t('prices.cropSubtitle')}
        backTo="/prices"
        badge={<Badge variant="neutral">{t('prices.estimate')}</Badge>}
      />
      <div className="grid gap-3 md:grid-cols-3">
        <PriceFigure kind="farmGate" figure={data.farm_gate} />
        <PriceFigure kind="dhakaRetail" figure={data.dhaka_retail} />
        <PriceFigure kind="harvestx" figure={data.harvestx} />
      </div>
      <ChartCard title={t('prices.chartTitle')} config={config} isEmpty={chartData.length === 0}>
        <BarChart data={chartData} accessibilityLayer>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="name" tickLine={false} axisLine={false} />
          <YAxis width={40} tickLine={false} axisLine={false} />
          <ChartTooltip content={<ChartTooltipContent hideLabel formatter={(_, __, item) => item.payload.text} />} />
          <Bar dataKey="value" radius={4} />
        </BarChart>
      </ChartCard>
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('prices.earningsTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="max-w-xs space-y-2">
            <Label htmlFor="quantity-kg">{t('prices.quantityLabel')}</Label>
            <Input
              id="quantity-kg"
              inputMode="decimal"
              className="h-11"
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-invalid={!valid}
              placeholder={data.quantity_kg ?? ''}
            />
            {!valid && <p className="text-sm text-destructive-text">{t('prices.quantityInvalid')}</p>}
            {data.is_default_quantity && data.quantity_kg && (
              <p className="text-sm text-muted-foreground">{t('prices.sampleQuantity', { kg: data.quantity_kg })}</p>
            )}
          </div>
          {earnings ? (
            <div className="grid gap-6 md:grid-cols-2">
              <EarningsColumn
                title={t('prices.traditional')}
                rows={[
                  { label: t('prices.gross'), value: money(earnings.traditional.gross) },
                  { label: t('prices.weightDeduction'), value: money(earnings.traditional.weight_deduction) },
                  { label: t('prices.commission'), value: money(earnings.traditional.commission) },
                  { label: t('prices.transport'), value: money(earnings.traditional.transport) },
                  { label: t('prices.net'), value: money(earnings.traditional.net) },
                ]}
              />
              <EarningsColumn
                title={t('prices.harvestx')}
                rows={[
                  { label: t('prices.gross'), value: money(earnings.harvestx.gross) },
                  { label: t('prices.commission'), value: money(earnings.harvestx.commission) },
                  { label: t('prices.net'), value: money(earnings.harvestx.net) },
                ]}
              />
            </div>
          ) : (
            <Alert>
              <AlertDescription>{t('prices.noData')}</AlertDescription>
            </Alert>
          )}
          {data.assumptions && (
            <div className="space-y-1">
              <h3 className="font-medium">{t('prices.assumptions')}</h3>
              <KeyValueList
                items={ASSUMPTION_KEYS.filter((key) => data.assumptions[key]).map((key) => {
                  const a = data.assumptions[key];
                  return {
                    label: t(`prices.assumption.${key}`, { defaultValue: key }),
                    value: `${a.value} · ${a.source ?? ''}${a.date ? ` · ${formatDate(a.date, lang)}` : ''}`,
                  };
                })}
              />
            </div>
          )}
          <p className="text-sm text-muted-foreground">{t('prices.estimateNote')}</p>
        </CardContent>
      </Card>
    </div>
  );
}
