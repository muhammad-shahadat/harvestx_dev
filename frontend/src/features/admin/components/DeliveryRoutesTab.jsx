import { Route } from 'lucide-react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import { ActiveBadge, FieldBlock, SwitchField } from '@/features/admin/components/CrudFields';
import DistrictSelect from '@/features/admin/components/DistrictSelect';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useCreateDeliveryRoute, useDeliveryRoutes, useUpdateDeliveryRoute } from '@/features/admin/catalogueApi';
import { routeSchema } from '@/features/admin/catalogueSchemas';
import { usePageParams } from '@/features/admin/usePage';
import TextField from '@/features/auth/components/TextField';
import { useLang } from '@/hooks/useLang';
import { pickName } from '@/lib/format';

/** District-to-district routes the platform delivers on, with the fee guide used to plan the delivery charge. */
export default function DeliveryRoutesTab({ canEdit }) {
  const { t } = useTranslation();
  const lang = useLang();
  const routes = useDeliveryRoutes(usePageParams());
  const create = useCreateDeliveryRoute();
  const update = useUpdateDeliveryRoute();
  const place = (route, prefix) =>
    pickName({ name_bn: route[`${prefix}_district_name_bn`], name_en: route[`${prefix}_district_name_en`] }, lang);

  const columns = [
    {
      id: 'route',
      header: t('catalogue.coverage.route'),
      cell: ({ row }) => (
        <span className="font-medium">
          {place(row.original, 'origin')} → {place(row.original, 'destination')}
        </span>
      ),
    },
    {
      id: 'fee',
      header: t('catalogue.coverage.feeGuide'),
      meta: { align: 'right' },
      cell: ({ row }) => (row.original.base_fee ? <Money value={row.original.base_fee} /> : t('catalogue.coverage.noFee')),
    },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  return (
    <SimpleCrudPage
      bare
      canEdit={canEdit}
      addLabel={t('catalogue.coverage.addRoute')}
      query={routes}
      columns={columns}
      emptyIcon={Route}
      emptyTitle={t('catalogue.coverage.emptyRoutes')}
      form={{
        schema: (record) => routeSchema(!record),
        fieldNames: ['origin_district_id', 'destination_district_id', 'base_fee', 'is_active'],
        title: (record) => t(record ? 'catalogue.coverage.editRoute' : 'catalogue.coverage.addRoute'),
        description: () => t('catalogue.coverage.feeHelp'),
        defaults: (record) => ({
          origin_district_id: record ? String(record.origin_district_id) : '',
          destination_district_id: record ? String(record.destination_district_id) : '',
          base_fee: record?.base_fee ?? '',
          is_active: record?.is_active ?? true,
        }),
        fields: ({ register, control, errors, isNew, record }) => (
          <>
            {isNew ? (
              <>
                <FieldBlock id="route-origin" label={t('catalogue.coverage.origin')} error={errors.origin_district_id}>
                  <Controller control={control} name="origin_district_id" render={({ field }) => <DistrictSelect id="route-origin" value={field.value} onChange={field.onChange} />} />
                </FieldBlock>
                <FieldBlock id="route-destination" label={t('catalogue.coverage.destination')} error={errors.destination_district_id}>
                  <Controller control={control} name="destination_district_id" render={({ field }) => <DistrictSelect id="route-destination" value={field.value} onChange={field.onChange} />} />
                </FieldBlock>
              </>
            ) : (
              <p className="font-medium">
                {place(record, 'origin')} → {place(record, 'destination')}
              </p>
            )}
            <TextField id="route-fee" inputMode="decimal" label={t('catalogue.coverage.feeGuide')} hint={t('catalogue.coverage.feeHint')} error={errors.base_fee} {...register('base_fee')} />
            {!isNew && <SwitchField id="route-active" control={control} name="is_active" label={t('catalogue.activeLabel')} />}
          </>
        ),
        submit: (values, record) => {
          if (!record) {
            return create.mutateAsync({
              origin_district_id: Number(values.origin_district_id),
              destination_district_id: Number(values.destination_district_id),
              ...(values.base_fee ? { base_fee: values.base_fee } : {}),
            });
          }
          const body = {};
          if (values.base_fee !== (record.base_fee ?? '')) body.base_fee = values.base_fee || null;
          if (values.is_active !== record.is_active) body.is_active = values.is_active;
          return Object.keys(body).length ? update.mutateAsync({ id: record.id, ...body }) : Promise.resolve();
        },
      }}
    />
  );
}
