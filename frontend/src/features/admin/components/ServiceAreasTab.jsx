import { MapPinned } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router';
import FilterBar from '@/components/common/FilterBar';
import LocationPicker from '@/components/common/LocationPicker';
import { ActiveBadge, FieldBlock, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useCreateServiceArea, useServiceAreas, useUpdateServiceArea } from '@/features/admin/catalogueApi';
import { savePatch, serviceAreaSchema } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import { useDistricts } from '@/features/browse/masterData';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

const FLAGS = ['supports_pickup', 'supports_delivery', 'is_active'];

/** Where pickup and delivery are offered. A row without an upazila covers its whole district. */
export default function ServiceAreasTab({ canEdit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const [params] = useSearchParams();
  const districts = useDistricts();
  const areas = useServiceAreas({ ...usePageParams(), district_id: params.get('district_id') || undefined });
  const create = useCreateServiceArea();
  const update = useUpdateServiceArea();
  const yes = (value) => t(value ? 'common.yes' : 'common.no');

  const columns = [
    {
      id: 'place',
      header: t('catalogue.coverage.place'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{pickName({ name_bn: row.original.district_name_bn, name_en: row.original.district_name_en }, lang)}</p>
          <p className="text-sm text-muted-foreground">
            {row.original.upazila_id
              ? pickName({ name_bn: row.original.upazila_name_bn, name_en: row.original.upazila_name_en }, lang)
              : t('catalogue.coverage.wholeDistrict')}
          </p>
        </div>
      ),
    },
    { id: 'pickup', header: t('catalogue.coverage.pickup'), cell: ({ row }) => yes(row.original.supports_pickup) },
    { id: 'delivery', header: t('catalogue.coverage.delivery'), cell: ({ row }) => yes(row.original.supports_delivery) },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      bare
      canEdit={canEdit}
      addLabel={t('catalogue.coverage.addArea')}
      query={areas}
      columns={columns}
      emptyIcon={MapPinned}
      emptyTitle={t('catalogue.coverage.emptyAreas')}
      filters={
        <FilterBar
          hideSearch
          selects={[
            {
              param: 'district_id',
              label: t('location.district'),
              options: (districts.data ?? []).map((d) => ({ value: String(d.id), label: pickName(d, lang) })),
            },
          ]}
        />
      }
      form={{
        schema: (record) => serviceAreaSchema(!record),
        fieldNames: ['district_id', 'upazila_id', ...FLAGS],
        title: (record) => t(record ? 'catalogue.coverage.editArea' : 'catalogue.coverage.addArea'),
        defaults: (record) => ({
          district_id: record ? String(record.district_id) : '',
          upazila_id: record?.upazila_id ? String(record.upazila_id) : '',
          supports_pickup: record?.supports_pickup ?? true,
          supports_delivery: record?.supports_delivery ?? true,
          is_active: record?.is_active ?? true,
        }),
        fields: ({ control, errors, isNew, record, watch, setValue }) => (
          <>
            {isNew ? (
              <FieldBlock id="location-district" label={t('location.district')} error={errors.district_id ?? errors.upazila_id} hint={t('catalogue.coverage.upazilaOptional')}>
                <LocationPicker
                  value={{ district_id: watch('district_id'), upazila_id: watch('upazila_id') }}
                  onChange={(next) => {
                    setValue('district_id', String(next.district_id ?? ''));
                    setValue('upazila_id', String(next.upazila_id ?? ''));
                  }}
                />
              </FieldBlock>
            ) : (
              <p className="font-medium">
                {pickName({ name_bn: record.district_name_bn, name_en: record.district_name_en }, lang)}
                {record.upazila_id && ` · ${pickName({ name_bn: record.upazila_name_bn, name_en: record.upazila_name_en }, lang)}`}
              </p>
            )}
            <SwitchField id="area-pickup" control={control} name="supports_pickup" label={t('catalogue.coverage.pickup')} />
            <SwitchField id="area-delivery" control={control} name="supports_delivery" label={t('catalogue.coverage.delivery')} />
            {!isNew && <SwitchField id="area-active" control={control} name="is_active" label={t('catalogue.activeLabel')} />}
          </>
        ),
        submit: (values, record) =>
          record
            ? savePatch(update, record, values, FLAGS)
            : create.mutateAsync({
                district_id: Number(values.district_id),
                ...(values.upazila_id ? { upazila_id: Number(values.upazila_id) } : {}),
                supports_pickup: values.supports_pickup,
                supports_delivery: values.supports_delivery,
              }),
      }}
    />
  );
}
