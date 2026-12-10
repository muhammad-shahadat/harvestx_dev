import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import {
  PAYOUT_METHOD_KINDS,
  emptyPayoutMethod,
  payoutMethodSchema,
  toPayoutMethodBody,
} from '@/features/payouts/schemas';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';

const FIELDS = ['kind', 'provider', 'account_name', 'account_number', 'branch', 'routing_number'];

/**
 * Bank or mobile wallet details. `onSubmit(body)` returns a promise. The account number is never kept after the
 * submit: the whole form is reset (to empty) as soon as the server accepts it, and a failed submit keeps only what
 * the user typed so they can fix it.
 */
export default function PayoutMethodForm({ onSubmit, pending }) {
  const { t } = useTranslation();
  const {
    register,
    control,
    handleSubmit,
    setError,
    reset,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(payoutMethodSchema),
    defaultValues: emptyPayoutMethod,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const kind = useWatch({ control, name: 'kind' });
  const isBank = kind === 'bank';

  const submit = async (values) => {
    try {
      await onSubmit(toPayoutMethodBody(values));
      reset(emptyPayoutMethod);
    } catch (err) {
      if (!applyFieldErrors(err, setError, FIELDS)) {
        setError('root.server', { type: 'server', message: getErrorMessage(err, t) });
      }
    }
  };

  return (
    <form onSubmit={handleSubmit(submit)} noValidate autoComplete="off" className="space-y-4">
      {errors.root?.server && <FormAlert>{errors.root.server.message}</FormAlert>}
      <Controller
        control={control}
        name="kind"
        render={({ field }) => (
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('payouts.method.kind')}</legend>
            <RadioGroup value={field.value} onValueChange={field.onChange} className="grid gap-2 sm:grid-cols-2">
              {PAYOUT_METHOD_KINDS.map((value) => (
                <Label
                  key={value}
                  htmlFor={`payout-kind-${value}`}
                  className="flex min-h-11 items-center gap-3 rounded-lg border p-3"
                >
                  <RadioGroupItem id={`payout-kind-${value}`} value={value} />
                  {t(`payouts.method.kinds.${value}`)}
                </Label>
              ))}
            </RadioGroup>
          </fieldset>
        )}
      />
      <TextField
        id="payout-provider"
        label={t(isBank ? 'payouts.method.bankName' : 'payouts.method.walletName')}
        hint={t(isBank ? 'payouts.method.bankNameHint' : 'payouts.method.walletNameHint')}
        error={errors.provider}
        {...register('provider')}
      />
      <TextField
        id="payout-account-name"
        label={t('payouts.method.accountName')}
        error={errors.account_name}
        {...register('account_name')}
      />
      <TextField
        id="payout-account-number"
        label={t('payouts.method.accountNumber')}
        hint={t('payouts.method.accountNumberHint')}
        error={errors.account_number}
        inputMode="numeric"
        autoComplete="off"
        {...register('account_number')}
      />
      {isBank && (
        <>
          <TextField
            id="payout-branch"
            label={t('payouts.method.branch')}
            error={errors.branch}
            {...register('branch')}
          />
          <TextField
            id="payout-routing"
            label={t('payouts.method.routing')}
            hint={t('payouts.method.routingHint')}
            error={errors.routing_number}
            inputMode="numeric"
            autoComplete="off"
            {...register('routing_number')}
          />
        </>
      )}
      <LoadingButton type="submit" pending={pending} className="h-11 w-full sm:w-auto">
        {t('payouts.method.submit')}
      </LoadingButton>
    </form>
  );
}
