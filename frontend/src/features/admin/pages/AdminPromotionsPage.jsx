import { Percent } from 'lucide-react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import CropPicker from '@/components/common/CropPicker';
import DateTime from '@/components/common/DateTime';
import Money from '@/components/common/Money';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import DistrictSelect from '@/features/admin/components/DistrictSelect';
import { ActiveBadge, FieldBlock, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useCreatePromotion, usePromotions, useUpdatePromotion } from '@/features/admin/catalogueApi';
import { promotionSchema } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import { useCrops, useDistricts } from '@/features/browse/masterData';
import TextField from '@/features/auth/components/TextField';
import { useLang } from '@/hooks/useLang';
import { dhakaInputToIso, formatMoney, isoToDhakaInput, pickName, toLocaleDigits } from '@/lib/format';

/** /admin/promotions: discounts the checkout can apply. Percent or a fixed amount, for a time window, optionally one district or crop. */
export default function AdminPromotionsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const promotions = usePromotions(usePageParams());
  const districts = useDistricts();
  const crops = useCrops();
  const create = useCreatePromotion();
  const update = useUpdatePromotion();
  const nameOf = (list, id) => {
    const found = list?.find((item) => item.id === id);
    return found ? pickName(found, lang) : null;
  };

  const columns = [
    { id: 'name', header: t('catalogue.name'), cell: ({ row }) => <span className="font-medium">{row.original.name}</span> },
    {
      id: 'value',
      header: t('catalogue.promotions.value'),
      cell: ({ row }) =>
        row.original.kind === 'percent' ? `${toLocaleDigits(row.original.value, lang)}%` : <Money value={row.original.value} />,
    },
    {
      id: 'period',
      header: t('catalogue.promotions.period'),
      cell: ({ row }) => (
        <span className="space-y-0.5">
          <DateTime value={row.original.starts_at} className="block" />
          <DateTime value={row.original.ends_at} className="block text-muted-foreground" />
        </span>
      ),
    },
    {
      id: 'scope',
      header: t('catalogue.promotions.scope'),
      cell: ({ row }) => {
        const parts = [
          nameOf(districts.data, row.original.district_id),
          nameOf(crops.data, row.original.crop_id),
          row.original.min_subtotal ? t('catalogue.promotions.minShort', { amount: formatMoney(row.original.min_subtotal, lang) }) : null,
        ].filter(Boolean);
        return parts.length ? parts.join(' · ') : t('catalogue.promotions.everywhere');
      },
    },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.promotions.title')}
      subtitle={t('catalogue.promotions.subtitle')}
      addLabel={t('catalogue.promotions.add')}
      query={promotions}
      columns={columns}
      emptyIcon={Percent}
      emptyTitle={t('catalogue.promotions.emptyTitle')}
      emptyText={t('catalogue.promotions.emptyText')}
      form={{
        schema: promotionSchema,
        fieldNames: ['name', 'kind', 'value', 'starts_at', 'ends_at', 'district_id', 'crop_id', 'min_subtotal', 'is_active'],
        title: (record) => t(record ? 'catalogue.promotions.editTitle' : 'catalogue.promotions.addTitle'),
        defaults: (record) => ({
          name: record?.name ?? '',
          kind: record?.kind ?? 'percent',
          value: record?.value ?? '',
          starts_at: isoToDhakaInput(record?.starts_at),
          ends_at: isoToDhakaInput(record?.ends_at),
          district_id: record?.district_id ? String(record.district_id) : '',
          crop_id: record?.crop_id ? String(record.crop_id) : '',
          min_subtotal: record?.min_subtotal ?? '',
          is_active: record?.is_active ?? true,
        }),
        fields: ({ register, control, errors }) => (
          <>
            <TextField id="promo-name" label={t('catalogue.name')} error={errors.name} {...register('name')} />
            <FieldBlock id="promo-kind" label={t('catalogue.promotions.kind')} error={errors.kind}>
              <Controller
                control={control}
                name="kind"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="promo-kind" className="h-11 w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="percent">{t('catalogue.promotions.percent')}</SelectItem>
                      <SelectItem value="fixed">{t('catalogue.promotions.fixed')}</SelectItem>
                    </SelectContent>
                  </Select>
                )}
              />
            </FieldBlock>
            <TextField id="promo-value" inputMode="decimal" label={t('catalogue.promotions.value')} error={errors.value} {...register('value')} />
            <TextField id="promo-start" type="datetime-local" label={t('catalogue.promotions.starts')} hint={t('catalogue.promotions.dhakaTime')} error={errors.starts_at} {...register('starts_at')} />
            <TextField id="promo-end" type="datetime-local" label={t('catalogue.promotions.ends')} error={errors.ends_at} {...register('ends_at')} />
            <FieldBlock id="promo-district" label={t('catalogue.promotions.district')} error={errors.district_id}>
              <Controller
                control={control}
                name="district_id"
                render={({ field }) => (
                  <DistrictSelect id="promo-district" value={field.value} onChange={field.onChange} noneLabel={t('catalogue.promotions.anyDistrict')} />
                )}
              />
            </FieldBlock>
            <FieldBlock id="promo-crop" label={t('catalogue.promotions.crop')} error={errors.crop_id}>
              <Controller
                control={control}
                name="crop_id"
                render={({ field }) => (
                  <div className="space-y-2">
                    <CropPicker id="promo-crop" value={field.value} onChange={field.onChange} />
                    {field.value && (
                      <Button type="button" variant="ghost" className="h-11" onClick={() => field.onChange('')}>
                        {t('catalogue.promotions.anyCrop')}
                      </Button>
                    )}
                  </div>
                )}
              />
            </FieldBlock>
            <TextField id="promo-min" inputMode="decimal" label={t('catalogue.promotions.minSubtotal')} hint={t('catalogue.promotions.minHint')} error={errors.min_subtotal} {...register('min_subtotal')} />
            <SwitchField id="promo-active" control={control} name="is_active" label={t('catalogue.activeLabel')} />
          </>
        ),
        submit: (values, record) => {
          const body = {
            name: values.name,
            kind: values.kind,
            value: values.value,
            starts_at: dhakaInputToIso(values.starts_at),
            ends_at: dhakaInputToIso(values.ends_at),
            district_id: values.district_id ? Number(values.district_id) : null,
            crop_id: values.crop_id ? Number(values.crop_id) : null,
            min_subtotal: values.min_subtotal || null,
            is_active: values.is_active,
          };
          if (record) return update.mutateAsync({ id: record.id, ...body });
          return create.mutateAsync(Object.fromEntries(Object.entries(body).filter(([, v]) => v !== null)));
        },
      }}
    />
  );
}
