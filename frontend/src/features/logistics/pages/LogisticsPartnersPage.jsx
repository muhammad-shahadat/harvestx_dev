import { Tags } from 'lucide-react';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import FilterBar from '@/components/common/FilterBar';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ActiveBadge, SwitchField } from '@/features/admin/components/CrudFields';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { usePageParams } from '@/features/admin/usePage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useCreatePartner, usePartners, useUpdatePartner } from '@/features/logistics/api';
import { CallLink } from '@/features/logistics/components/LogisticsParts';
import {
  PARTNER_FIELDS,
  PARTNER_NOTES_MAX,
  PARTNER_NAME_MAX,
  VEHICLE_REG_MAX,
  VEHICLE_TYPE_MAX,
  partnerDefaults,
  partnerSchema,
  toPartnerBody,
} from '@/features/logistics/schemas';

/** /logistics/partners: the transport partners operations staff give runs to (records, not users). */
export default function LogisticsPartnersPage() {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const active = params.get('active');
  const partners = usePartners({
    ...usePageParams(),
    ...(active ? { is_active: active === 'active' } : {}),
  });
  const create = useCreatePartner();
  const update = useUpdatePartner();

  const columns = [
    {
      id: 'name',
      header: t('logistics.partners.name'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{row.original.name}</p>
          {row.original.notes && (
            <p className="line-clamp-2 text-sm text-muted-foreground">{row.original.notes}</p>
          )}
        </div>
      ),
    },
    {
      id: 'phone',
      header: t('logistics.partners.phone'),
      cell: ({ row }) => <CallLink number={row.original.contact_phone} label={row.original.name} />,
    },
    {
      id: 'vehicle',
      header: t('logistics.partners.vehicle'),
      cell: ({ row }) =>
        [row.original.vehicle_type, row.original.vehicle_reg].filter(Boolean).join(' · ') || '—',
    },
    {
      id: 'status',
      header: t('catalogue.status'),
      cell: ({ row }) => <ActiveBadge active={row.original.is_active} />,
    },
  ];

  return (
    <SimpleCrudPage
      title={t('logistics.partners.title')}
      subtitle={t('logistics.partners.subtitle')}
      addLabel={t('logistics.partners.add')}
      query={partners}
      columns={columns}
      emptyIcon={Tags}
      emptyTitle={t('logistics.partners.emptyTitle')}
      emptyText={t('logistics.partners.emptyText')}
      filters={
        <FilterBar
          hideSearch
          selects={[
            {
              param: 'active',
              label: t('catalogue.status'),
              options: [
                { value: 'active', label: t('catalogue.active') },
                { value: 'inactive', label: t('catalogue.inactive') },
              ],
            },
          ]}
        />
      }
      form={{
        schema: partnerSchema,
        fieldNames: PARTNER_FIELDS,
        title: (record) =>
          t(record ? 'logistics.partners.editTitle' : 'logistics.partners.addTitle'),
        description: (record) => (record ? undefined : t('logistics.partners.addHelp')),
        defaults: partnerDefaults,
        fields: ({ register, control, errors, isNew }) => (
          <>
            <TextField
              id="partner-name"
              label={t('logistics.partners.name')}
              maxLength={PARTNER_NAME_MAX}
              error={errors.name}
              {...register('name')}
            />
            <TextField
              id="partner-phone"
              type="tel"
              inputMode="tel"
              dir="ltr"
              label={t('logistics.partners.phone')}
              hint={t('logistics.partners.phoneHint')}
              error={errors.contact_phone}
              {...register('contact_phone')}
            />
            <TextField
              id="partner-vehicle-type"
              label={t('logistics.partners.vehicleType')}
              maxLength={VEHICLE_TYPE_MAX}
              error={errors.vehicle_type}
              {...register('vehicle_type')}
            />
            <TextField
              id="partner-vehicle-reg"
              label={t('logistics.partners.vehicleReg')}
              maxLength={VEHICLE_REG_MAX}
              error={errors.vehicle_reg}
              {...register('vehicle_reg')}
            />
            <div className="space-y-2">
              <Label htmlFor="partner-notes">{t('logistics.partners.notes')}</Label>
              <Textarea
                id="partner-notes"
                rows={3}
                maxLength={PARTNER_NOTES_MAX}
                {...register('notes')}
              />
              {errors.notes && (
                <p className="text-sm text-destructive-text">{errorText(errors.notes)}</p>
              )}
            </div>
            {!isNew && (
              <SwitchField
                control={control}
                name="is_active"
                id="partner-active"
                label={t('logistics.partners.active')}
                hint={t('logistics.partners.activeHint')}
              />
            )}
          </>
        ),
        submit: async (values, record) => {
          const body = toPartnerBody(values, record);
          if (!record) return create.mutateAsync(body);
          // Nothing changed: there is nothing to send (the server refuses an empty change).
          if (Object.keys(body).length === 0) return undefined;
          return update.mutateAsync({ id: record.id, body });
        },
      }}
    />
  );
}
