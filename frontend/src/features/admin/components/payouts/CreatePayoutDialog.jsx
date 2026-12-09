import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import { Textarea } from '@/components/ui/textarea';
import { useCreatePayout } from '@/features/admin/payoutApi';
import {
  CREATE_PAYOUT_FIELDS,
  PAYOUT_REASON_MAX,
  createPayoutSchema,
  toCreatePayoutBody,
} from '@/features/admin/payoutSchemas';
import MoneyDialogShell, { AmountField } from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import Field from '@/features/listings/components/FormField';

/**
 * Record a payout against a settlement. The amount starts at what the server says is still to pay (`outstanding`) and the
 * server refuses more. A retry (`retryOf` = the failed or reversed payout) also asks for the reason and sends `retry_of_id`.
 */
export default function CreatePayoutDialog({ open, onOpenChange, settlement, retryOf = null, onCreated }) {
  const { t } = useTranslation();
  const create = useCreatePayout();
  const isRetry = Boolean(retryOf);
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: createPayoutSchema(isRetry),
    defaults: { amount: settlement?.outstanding ?? '', reason: '' },
    fields: CREATE_PAYOUT_FIELDS,
    submit: async (values) => {
      const result = await create.mutateAsync(toCreatePayoutBody(values, { settlementId: settlement.id, retryOfId: retryOf?.id }));
      onOpenChange(false);
      onCreated?.(result);
    },
  });
  const { errors } = form.formState;

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t(isRetry ? 'adminPayouts.payouts.retryTitle' : 'adminPayouts.payouts.createTitle', { number: settlement?.order_number })}
      description={t(isRetry ? 'adminPayouts.payouts.retryText' : 'adminPayouts.payouts.createText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t(isRetry ? 'adminPayouts.payouts.retryConfirm' : 'adminPayouts.payouts.createConfirm')}
    >
      {settlement && (
        <p className="rounded-md bg-secondary p-3 text-sm" role="status">
          {t('adminPayouts.payouts.availableNow')} <Money value={settlement.outstanding} className="font-semibold" />
        </p>
      )}
      <AmountField id="payout-amount" label={t('adminPayouts.payouts.amount')} error={errors.amount} register={form.register('amount')} />
      {isRetry && (
        <Field id="payout-reason" label={t('adminPayouts.payouts.retryReason')} error={errors.reason} hint={t('adminPayouts.payouts.retryReasonHint')}>
          <Textarea id="payout-reason" maxLength={PAYOUT_REASON_MAX} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
        </Field>
      )}
    </MoneyDialogShell>
  );
}
