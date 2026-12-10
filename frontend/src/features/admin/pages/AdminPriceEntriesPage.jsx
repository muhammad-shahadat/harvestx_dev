import { useState } from 'react';
import { History, TrendingUp } from 'lucide-react';
import { Controller } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import CropPicker from '@/components/common/CropPicker';
import FilterBar from '@/components/common/FilterBar';
import Money from '@/components/common/Money';
import UnitSelect from '@/components/common/UnitSelect';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FieldBlock } from '@/features/admin/components/CrudFields';
import PriceRevisionsDialog from '@/features/admin/components/PriceRevisionsDialog';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import {
  useAdminMarkets,
  useCorrectPriceEntry,
  useCreatePriceEntry,
  useExpirePriceEntry,
  usePriceEntries,
} from '@/features/admin/catalogueApi';
import { priceEntrySchema, savePatch } from '@/features/admin/catalogueSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { usePageParams } from '@/features/admin/usePage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useLang } from '@/hooks/useLang';
import { dhakaToday, formatDate, pickName } from '@/lib/format';
import { toast } from 'sonner';

const FIELDS = ['price_type', 'crop_id', 'market_id', 'price', 'unit_id', 'observed_on', 'source'];

/** /admin/price-entries: retail and farm-gate prices. Edit needs a reason; "Expire" takes an entry out of use. */
export default function AdminPriceEntriesPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const priceType = params.get('price_type') || undefined;
  const state = params.get('state');
  const { page, limit } = usePageParams();
  const entries = usePriceEntries({ page, limit, price_type: priceType });
  const markets = useAdminMarkets({ limit: 100 });
  const create = useCreatePriceEntry();
  const correct = useCorrectPriceEntry();
  const expire = useExpirePriceEntry();
  const [expiring, setExpiring] = useState(null);
  const [history, setHistory] = useState(null);

  // The server has no current-or-expired filter, so this one narrows the page that was loaded.
  const shown = !entries.data || !state
    ? entries
    : { ...entries, data: { ...entries.data, items: entries.data.items.filter((e) => (state === 'expired' ? e.is_expired : !e.is_expired)) } };

  const columns = [
    {
      id: 'crop',
      header: t('catalogue.prices.crop'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{pickName({ name_bn: row.original.crop_name_bn, name_en: row.original.crop_name_en }, lang)}</p>
          <p className="text-sm text-muted-foreground">{pickName({ name_bn: row.original.market_name_bn, name_en: row.original.market_name_en }, lang)}</p>
        </div>
      ),
    },
    {
      id: 'type',
      header: t('catalogue.prices.type'),
      cell: ({ row }) => <Badge variant={row.original.price_type === 'retail' ? 'info' : 'neutral'}>{t(`catalogue.prices.types.${row.original.price_type}`)}</Badge>,
    },
    {
      id: 'price',
      header: t('catalogue.prices.price'),
      meta: { align: 'right' },
      cell: ({ row }) => (
        <span>
          <Money value={row.original.price} /> / {row.original.unit_code}
        </span>
      ),
    },
    { id: 'date', header: t('catalogue.prices.observedOn'), cell: ({ row }) => formatDate(row.original.observed_on, lang) },
    { id: 'source', header: t('catalogue.prices.source'), cell: ({ row }) => <span className="break-words">{row.original.source}</span> },
    {
      id: 'state',
      header: t('catalogue.status'),
      cell: ({ row }) =>
        row.original.is_expired ? (
          <Badge variant="neutral">{t('catalogue.prices.expired')}</Badge>
        ) : (
          <Badge variant={row.original.is_current ? 'success' : 'warning'}>
            {t(row.original.is_current ? 'catalogue.prices.current' : 'catalogue.prices.notCurrent')}
          </Badge>
        ),
    },
  ];

  function doExpire(reason) {
    expire.mutate(
      { id: expiring.id, reason },
      {
        onSuccess: () => {
          setExpiring(null);
          toast.success(t('catalogue.prices.expiredDone'));
        },
        onError: (err) => {
          setExpiring(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  const marketOptions = (markets.data?.items ?? []).filter((m) => m.is_active);

  return (
    <SimpleCrudPage
      title={t('catalogue.prices.title')}
      subtitle={t('catalogue.prices.subtitle')}
      addLabel={t('catalogue.prices.add')}
      query={shown}
      columns={columns}
      emptyIcon={TrendingUp}
      emptyTitle={t('catalogue.prices.emptyTitle')}
      emptyText={t('catalogue.prices.emptyText')}
      filters={
        <FilterBar
          hideSearch
          selects={[
            {
              param: 'price_type',
              label: t('catalogue.prices.type'),
              options: ['retail', 'farm_gate'].map((value) => ({ value, label: t(`catalogue.prices.types.${value}`) })),
            },
            {
              param: 'state',
              label: t('catalogue.status'),
              options: ['current', 'expired'].map((value) => ({ value, label: t(`catalogue.prices.${value}`) })),
            },
          ]}
        />
      }
      rowActions={(entry) => (
        <>
          <Button variant="ghost" className="h-11 md:h-10" onClick={() => setHistory(entry)}>
            <History className="size-4" aria-hidden="true" />
            {t('catalogue.prices.history')}
          </Button>
          {!entry.is_expired && (
            <Button variant="outline" className="h-11 md:h-10" onClick={() => setExpiring(entry)}>
              {t('catalogue.prices.expire')}
            </Button>
          )}
        </>
      )}
      below={
        <>
          {history && <PriceRevisionsDialog entry={history} onClose={() => setHistory(null)} />}
          {expiring && (
            <ConfirmDialog
              open
              onOpenChange={(open) => !open && setExpiring(null)}
              title={t('catalogue.prices.expireTitle')}
              description={t('catalogue.prices.expireText')}
              confirmText={t('catalogue.prices.expire')}
              destructive
              askReason
              pending={expire.isPending}
              onConfirm={doExpire}
            />
          )}
        </>
      }
      form={{
        schema: (record) => priceEntrySchema(Boolean(record)),
        fieldNames: [...FIELDS, 'reason'],
        title: (record) => t(record ? 'catalogue.prices.editTitle' : 'catalogue.prices.addTitle'),
        defaults: (record) => ({
          price_type: record?.price_type ?? 'retail',
          crop_id: record ? String(record.crop_id) : '',
          market_id: record ? String(record.market_id) : '',
          price: record?.price ?? '',
          unit_id: record ? String(record.unit_id) : '',
          observed_on: record?.observed_on ?? dhakaToday(),
          source: record?.source ?? '',
          reason: '',
        }),
        fields: ({ register, control, errors, isNew }) => (
          <>
            <FieldBlock id="price-type" label={t('catalogue.prices.type')} error={errors.price_type}>
              <Controller
                control={control}
                name="price_type"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="price-type" className="h-11 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="retail">{t('catalogue.prices.types.retail')}</SelectItem>
                      <SelectItem value="farm_gate">{t('catalogue.prices.types.farm_gate')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </FieldBlock>
            <FieldBlock id="price-crop" label={t('catalogue.prices.crop')} error={errors.crop_id}>
              <Controller control={control} name="crop_id" render={({ field }) => <CropPicker id="price-crop" value={field.value} onChange={field.onChange} />} />
            </FieldBlock>
            <FieldBlock id="price-market" label={t('catalogue.prices.market')} error={errors.market_id}>
              <Controller
                control={control}
                name="market_id"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange} disabled={markets.isPending}>
                    <SelectTrigger id="price-market" className="h-11 w-full">
                      <SelectValue placeholder={t('catalogue.prices.pickMarket')} />
                    </SelectTrigger>
                    <SelectContent>
                      {marketOptions.map((market) => (
                        <SelectItem key={market.id} value={String(market.id)}>
                          {pickName(market, lang)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </FieldBlock>
            <TextField id="price-price" inputMode="decimal" label={t('catalogue.prices.price')} error={errors.price} {...register('price')} />
            <FieldBlock id="price-unit" label={t('catalogue.prices.unit')} error={errors.unit_id}>
              <Controller control={control} name="unit_id" render={({ field }) => <UnitSelect id="price-unit" value={field.value} onChange={field.onChange} />} />
            </FieldBlock>
            <TextField id="price-date" type="date" max={dhakaToday()} label={t('catalogue.prices.observedOn')} error={errors.observed_on} {...register('observed_on')} />
            <TextField id="price-source" label={t('catalogue.prices.source')} hint={t('catalogue.prices.sourceHint')} error={errors.source} {...register('source')} />
            {!isNew && (
              <div className="space-y-2">
                <Label htmlFor="price-reason">{t('common.reason')}</Label>
                <Textarea id="price-reason" maxLength={500} aria-required="true" aria-invalid={errors.reason ? true : undefined} {...register('reason')} />
                {errors.reason && <p className="text-sm text-destructive-text">{errorText(errors.reason)}</p>}
              </div>
            )}
          </>
        ),
        submit: (values, record) =>
          record
            ? savePatch(correct, record, values, FIELDS, { attach: { reason: values.reason }, numbers: ['crop_id', 'market_id', 'unit_id'] })
            : create.mutateAsync({
                price_type: values.price_type,
                crop_id: Number(values.crop_id),
                market_id: Number(values.market_id),
                price: values.price,
                unit_id: Number(values.unit_id),
                observed_on: values.observed_on,
                source: values.source,
              }),
      }}
    />
  );
}
