import { useState } from 'react';
import { Layers, TriangleAlert } from 'lucide-react';
import { Controller } from 'react-hook-form';
import { useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import CropPicker from '@/components/common/CropPicker';
import DateTime from '@/components/common/DateTime';
import FilterBar from '@/components/common/FilterBar';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { ActiveBadge, FieldBlock } from '@/features/admin/components/CrudFields';
import DistrictSelect from '@/features/admin/components/DistrictSelect';
import SimpleCrudPage from '@/features/admin/components/SimpleCrudPage';
import { useDeactivateThreshold, useSetThreshold, useThresholds } from '@/features/admin/catalogueApi';
import { thresholdSchema } from '@/features/admin/catalogueSchemas';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { usePageParams } from '@/features/admin/usePage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useLang } from '@/hooks/useLang';
import { pickName, toLocaleDigits } from '@/lib/format';

/** /admin/aggregation: the least total kg of a crop in a district before waiting orders go ahead. */
export default function AdminAggregationPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const [params] = useSearchParams();
  const active = params.get('active');
  const thresholds = useThresholds({ ...usePageParams(), ...(active ? { is_active: active === 'active' } : {}) });
  const set = useSetThreshold();
  const deactivate = useDeactivateThreshold();
  const [removing, setRemoving] = useState(null);

  const columns = [
    {
      id: 'place',
      header: t('catalogue.aggregation.place'),
      cell: ({ row }) => (
        <div className="min-w-0">
          <p className="font-medium">{pickName({ name_bn: row.original.crop_name_bn, name_en: row.original.crop_name_en }, lang)}</p>
          <p className="text-sm text-muted-foreground">{pickName({ name_bn: row.original.district_name_bn, name_en: row.original.district_name_en }, lang)}</p>
        </div>
      ),
    },
    {
      id: 'min',
      header: t('catalogue.aggregation.minKg'),
      meta: { align: 'right' },
      cell: ({ row }) => `${toLocaleDigits(row.original.min_kg, lang)} ${t('browse.kg')}`,
    },
    { id: 'since', header: t('catalogue.aggregation.since'), cell: ({ row }) => <DateTime value={row.original.created_at} /> },
    { id: 'status', header: t('catalogue.status'), cell: ({ row }) => <ActiveBadge active={row.original.is_active} /> },
  ];

  function doDeactivate(reason) {
    deactivate.mutate(
      { id: removing.id, reason },
      {
        onSuccess: () => {
          setRemoving(null);
          toast.success(t('catalogue.aggregation.removed'));
        },
        onError: (err) => {
          setRemoving(null);
          toast.error(errorMessage(err));
        },
      },
    );
  }

  return (
    <SimpleCrudPage
      title={t('catalogue.aggregation.title')}
      subtitle={t('catalogue.aggregation.subtitle')}
      addLabel={t('catalogue.aggregation.add')}
      allowEdit={false}
      query={thresholds}
      columns={columns}
      emptyIcon={Layers}
      emptyTitle={t('catalogue.aggregation.emptyTitle')}
      emptyText={t('catalogue.aggregation.emptyText')}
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
      rowActions={(item) =>
        item.is_active && (
          <Button variant="destructive" className="h-11 md:h-10" onClick={() => setRemoving(item)}>
            {t('catalogue.aggregation.remove')}
          </Button>
        )
      }
      below={
        removing && (
          <ConfirmDialog
            open
            onOpenChange={(open) => !open && setRemoving(null)}
            title={t('catalogue.aggregation.removeTitle')}
            description={t('catalogue.aggregation.removeText')}
            confirmText={t('catalogue.aggregation.remove')}
            destructive
            askReason
            pending={deactivate.isPending}
            onConfirm={doDeactivate}
          />
        )
      }
      form={{
        schema: thresholdSchema,
        fieldNames: ['district_id', 'crop_id', 'min_kg', 'reason'],
        title: () => t('catalogue.aggregation.addTitle'),
        defaults: () => ({ district_id: '', crop_id: '', min_kg: '', reason: '' }),
        fields: ({ register, control, errors }) => (
          <>
            <Alert>
              <TriangleAlert className="size-4" aria-hidden="true" />
              <AlertDescription>{t('catalogue.aggregation.warning')}</AlertDescription>
            </Alert>
            <FieldBlock id="threshold-district" label={t('location.district')} error={errors.district_id}>
              <Controller control={control} name="district_id" render={({ field }) => <DistrictSelect id="threshold-district" value={field.value} onChange={field.onChange} />} />
            </FieldBlock>
            <FieldBlock id="threshold-crop" label={t('catalogue.aggregation.crop')} error={errors.crop_id}>
              <Controller control={control} name="crop_id" render={({ field }) => <CropPicker id="threshold-crop" value={field.value} onChange={field.onChange} />} />
            </FieldBlock>
            <TextField id="threshold-kg" inputMode="decimal" label={t('catalogue.aggregation.minKg')} hint={t('catalogue.aggregation.replaces')} error={errors.min_kg} {...register('min_kg')} />
            <div className="space-y-2">
              <Label htmlFor="threshold-reason">{t('common.reason')}</Label>
              <Textarea id="threshold-reason" maxLength={500} {...register('reason')} />
              {errors.reason && <p className="text-sm text-destructive-text">{errorText(errors.reason)}</p>}
            </div>
          </>
        ),
        submit: (values) =>
          set.mutateAsync({
            district_id: Number(values.district_id),
            crop_id: Number(values.crop_id),
            min_kg: values.min_kg,
            ...(values.reason ? { reason: values.reason } : {}),
          }),
      }}
    />
  );
}
