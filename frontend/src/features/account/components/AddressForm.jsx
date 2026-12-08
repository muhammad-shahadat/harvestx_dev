import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { ADDRESS_PURPOSES, addressSchema, emptyAddress } from '@/features/account/schemas';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

const FIELDS = ['label', 'district_id', 'upazila_id', 'address_line', 'landmark', 'purpose', 'is_default'];

/** Address fields. `onSubmit(values)` returns a promise; a 422 from the server lands on the same fields. */
export default function AddressForm({ defaultValues = emptyAddress, onSubmit, pending, submitText }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(addressSchema),
    defaultValues,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const submit = async (values) => {
    try {
      await onSubmit(values);
    } catch (err) {
      if (!applyFieldErrors(err, setError, FIELDS)) setError('root.server', { type: 'server', message: getErrorMessage(err, t) });
    }
  };

  return (
    <form onSubmit={handleSubmit(submit)} noValidate className="space-y-4">
      {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
      <TextField
        id="address-label"
        label={t('account.address.label')}
        hint={t('account.address.labelHint')}
        error={errors.label}
        {...register('label')}
      />
      <Controller
        control={control}
        name="district_id"
        render={({ field: district }) => (
          <Controller
            control={control}
            name="upazila_id"
            render={({ field: upazila }) => (
              <div className="space-y-2">
                <LocationPicker
                  value={{ district_id: district.value, upazila_id: upazila.value }}
                  onChange={(next) => {
                    district.onChange(next.district_id);
                    upazila.onChange(next.upazila_id);
                  }}
                />
                {(errors.district_id || errors.upazila_id) && (
                  <p className="text-sm text-destructive-text">
                    {errorText(errors.district_id ?? errors.upazila_id)}
                  </p>
                )}
              </div>
            )}
          />
        )}
      />
      <TextField
        id="address-line"
        label={t('account.address.line')}
        autoComplete="street-address"
        error={errors.address_line}
        {...register('address_line')}
      />
      <TextField
        id="address-landmark"
        label={t('account.address.landmark')}
        error={errors.landmark}
        {...register('landmark')}
      />
      <Controller
        control={control}
        name="purpose"
        render={({ field }) => (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('account.address.purpose')}</legend>
            <RadioGroup value={field.value} onValueChange={field.onChange} className="flex flex-wrap gap-x-6">
              {ADDRESS_PURPOSES.map((value) => (
                <div key={value} className="flex min-h-11 items-center gap-2">
                  <RadioGroupItem id={`purpose-${value}`} value={value} />
                  <Label htmlFor={`purpose-${value}`}>{t(`account.address.purposes.${value}`)}</Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
        )}
      />
      <Controller
        control={control}
        name="is_default"
        render={({ field }) => (
          <div className="flex min-h-11 items-center gap-3">
            <Checkbox
              id="address-default"
              className="size-5"
              checked={field.value}
              onCheckedChange={(checked) => field.onChange(checked === true)}
            />
            <Label htmlFor="address-default">{t('account.address.makeDefault')}</Label>
          </div>
        )}
      />
      <LoadingButton type="submit" className="h-11 w-full" pending={pending}>
        {submitText}
      </LoadingButton>
    </form>
  );
}
