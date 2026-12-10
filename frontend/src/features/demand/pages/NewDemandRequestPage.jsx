import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import CropPicker from '@/components/common/CropPicker';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import PageHeader from '@/components/common/PageHeader';
import UnitSelect from '@/components/common/UnitSelect';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent } from '@/components/ui/card';
import { Textarea } from '@/components/ui/textarea';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useCreateDemandRequest } from '@/features/demand/api';
import {
  DEMAND_REQUEST_FIELDS,
  demandRequestSchema,
  emptyDemandRequest,
  toDemandRequestBody,
} from '@/features/demand/schemas';
import Field from '@/features/listings/components/FormField';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { dhakaToday } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

/** /buyer/demand-requests/new: post a request for a crop. */
export default function NewDemandRequestPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const create = useCreateDemandRequest();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [formError, setFormError] = useState(null);
  const today = dhakaToday();
  const schema = useMemo(() => demandRequestSchema(today), [today]);
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(schema), defaultValues: emptyDemandRequest, mode: 'onSubmit', reValidateMode: 'onChange' });
  const notes = useWatch({ control, name: 'notes' });

  const onSubmit = (values) => {
    setFormError(null);
    create.mutate(toDemandRequestBody(values), {
      onSuccess: (request) => {
        toast.success(t('demand.posted'));
        navigate(`/buyer/demand-requests/${request.id}`);
      },
      onError: (err) => {
        if (err.code === 'VALIDATION_FAILED' && applyFieldErrors(err, setError, DEMAND_REQUEST_FIELDS)) return;
        setFormError(getErrorMessage(err, t));
      },
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader title={t('demand.new.title')} subtitle={t('demand.new.subtitle')} backTo="/buyer/demand-requests" />
      <Card>
        <CardContent className="pt-6">
          <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            {(formError || errors.root?.server) && <FormAlert>{formError ?? errors.root.server.message}</FormAlert>}
            <Field id="demand-crop" label={t('demand.fields.crop')} error={errors.crop_id}>
              <Controller
                name="crop_id"
                control={control}
                render={({ field }) => <CropPicker id="demand-crop" value={field.value} onChange={field.onChange} />}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField
                id="demand-quantity"
                label={t('demand.fields.quantity')}
                inputMode="decimal"
                autoComplete="off"
                error={errors.quantity}
                {...register('quantity')}
              />
              <Field id="demand-unit" label={t('demand.fields.unit')} error={errors.unit_id}>
                <Controller
                  name="unit_id"
                  control={control}
                  render={({ field }) => <UnitSelect id="demand-unit" value={field.value} onChange={field.onChange} />}
                />
              </Field>
            </div>
            <TextField
              id="demand-price"
              label={t('demand.fields.targetPrice')}
              hint={t('demand.new.targetPriceHint')}
              inputMode="decimal"
              autoComplete="off"
              error={errors.max_price_per_unit}
              {...register('max_price_per_unit')}
            />
            <div className="space-y-2">
              <Controller
                name="district_id"
                control={control}
                render={({ field: district }) => (
                  <Controller
                    name="upazila_id"
                    control={control}
                    render={({ field: upazila }) => (
                      <LocationPicker
                        value={{ district_id: district.value, upazila_id: upazila.value }}
                        onChange={(next) => {
                          district.onChange(String(next.district_id ?? ''));
                          upazila.onChange(String(next.upazila_id ?? ''));
                        }}
                      />
                    )}
                  />
                )}
              />
              {(errors.district_id || errors.upazila_id) && (
                <p className="text-sm text-destructive-text">{t('validation.required')}</p>
              )}
            </div>
            <TextField
              id="demand-date"
              type="date"
              min={today}
              label={t('demand.fields.requiredBy')}
              hint={t('demand.new.requiredByHint')}
              error={errors.required_by}
              {...register('required_by')}
            />
            <Field id="demand-notes" label={t('demand.fields.notes')} error={errors.notes} hint={t('demand.maskingNote')}>
              <Textarea id="demand-notes" rows={4} aria-invalid={errors.notes ? true : undefined} {...register('notes')} />
              <p className="text-end text-xs text-muted-foreground">{notes?.length ?? 0} / 1000</p>
            </Field>
            {suspended && (
              <Alert>
                <AlertDescription>{t('demand.suspended')}</AlertDescription>
              </Alert>
            )}
            <div className="flex justify-end">
              <LoadingButton type="submit" className="h-11" pending={create.isPending} disabled={suspended}>
                {t('demand.post')}
              </LoadingButton>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
