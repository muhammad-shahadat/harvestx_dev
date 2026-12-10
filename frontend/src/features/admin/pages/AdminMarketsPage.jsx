import { Store } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import LocationPicker from '@/components/common/LocationPicker';
import { Badge } from '@/components/ui/badge';
import { ActiveBadge, FieldBlock, NameFields, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useAdminMarkets, useCreateMarket, useUpdateMarket } from '@/features/admin/catalogueApi';
import { marketSchema, savePatch } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import { useDistricts } from '@/features/browse/masterData';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** /admin/markets: price-survey markets. The Dhaka reference market is the one the price comparison uses. */
export default function AdminMarketsPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const markets = useAdminMarkets(usePageParams());
  const districts = useDistricts();
  const create = useCreateMarket();
  const update = useUpdateMarket();
  const districtName = (id) => {
    const district = districts.data?.find((d) => d.id === id);
    return district ? pickName(district, lang) : '';
  };

  const columns = [
    { id: 'name', header: t('catalogue.name'), cell: ({ row }) => <span className="font-medium">{pickName(row.original, lang)}</span> },
    { id: 'district', header: t('location.district'), cell: ({ row }) => districtName(row.original.district_id) },
    {
      id: 'dhaka',
      header: t('catalogue.markets.dhaka'),
      cell: ({ row }) => (row.original.is_dhaka_reference ? <Badge variant="info">{t('catalogue.markets.dhakaYes')}</Badge> : '—'),
    },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      title={t('catalogue.markets.title')}
      subtitle={t('catalogue.markets.subtitle')}
      addLabel={t('catalogue.markets.add')}
      query={markets}
      columns={columns}
      emptyIcon={Store}
      emptyTitle={t('catalogue.markets.emptyTitle')}
      emptyText={t('catalogue.markets.emptyText')}
      form={{
        schema: (record) => marketSchema(!record),
        fieldNames: ['name_bn', 'name_en', 'district_id', 'upazila_id', 'is_dhaka_reference', 'is_active'],
        title: (record) => t(record ? 'catalogue.markets.editTitle' : 'catalogue.markets.addTitle'),
        defaults: (record) => ({
          name_bn: record?.name_bn ?? '',
          name_en: record?.name_en ?? '',
          district_id: record ? String(record.district_id) : '',
          upazila_id: record?.upazila_id ? String(record.upazila_id) : '',
          is_dhaka_reference: record?.is_dhaka_reference ?? false,
          is_active: record?.is_active ?? true,
        }),
        fields: ({ register, control, errors, isNew, watch, setValue }) => (
          <>
            <NameFields register={register} errors={errors} idPrefix="market" />
            <FieldBlock id="location-district" label={t('location.district')} error={errors.district_id ?? errors.upazila_id} hint={isNew ? undefined : t('catalogue.markets.districtFixed')}>
              <LocationPicker
                value={{ district_id: watch('district_id'), upazila_id: watch('upazila_id') }}
                onChange={(next) => {
                  // A market stays in its district: when editing, only the upazila can change.
                  if (!isNew && next.district_id !== watch('district_id')) return;
                  setValue('district_id', String(next.district_id ?? ''), { shouldValidate: false });
                  setValue('upazila_id', String(next.upazila_id ?? ''), { shouldValidate: false });
                }}
              />
            </FieldBlock>
            <SwitchField id="market-dhaka" control={control} name="is_dhaka_reference" label={t('catalogue.markets.dhakaLabel')} hint={t('catalogue.markets.dhakaHint')} />
            {!isNew && <SwitchField id="market-active" control={control} name="is_active" label={t('catalogue.activeLabel')} />}
          </>
        ),
        submit: (values, record) => {
          if (!record) {
            return create.mutateAsync({
              name_bn: values.name_bn.trim(),
              name_en: values.name_en.trim(),
              district_id: Number(values.district_id),
              ...(values.upazila_id ? { upazila_id: Number(values.upazila_id) } : {}),
              is_dhaka_reference: values.is_dhaka_reference,
            });
          }
          const upazilaChanged = values.upazila_id !== (record.upazila_id ? String(record.upazila_id) : '');
          return savePatch(update, record, values, ['name_bn', 'name_en', 'is_dhaka_reference', 'is_active'], { extra: upazilaChanged ? { upazila_id: values.upazila_id ? Number(values.upazila_id) : null } : {} });
        },
      }}
    />
  );
}
