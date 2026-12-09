import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import { Input } from '@/components/ui/input';
import { useMarkPayoutPaid } from '@/features/admin/payoutApi';
import { MARK_PAID_FIELDS, PAYOUT_REFERENCE_MAX, emptyMarkPaid, markPaidSchema } from '@/features/admin/payoutSchemas';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import Field from '@/features/listings/components/FormField';
import { dhakaToday } from '@/lib/format';

/** Mark a payout as paid: the reference of the transfer and the day it was sent (not after today in Dhaka). */
export default function MarkPaidDialog({ open, onOpenChange, payout }) {
  const { t } = useTranslation();
  const mark = useMarkPayoutPaid();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: markPaidSchema,
    defaults: { ...emptyMarkPaid, paid_on: dhakaToday() },
    fields: MARK_PAID_FIELDS,
    submit: async (values) => {
      await mark.mutateAsync({ id: payout.id, reference: values.reference.trim(), paid_on: values.paid_on });
      onOpenChange(false);
    },
  });
  const { errors } = form.formState;

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminPayouts.payouts.paidTitle')}
      description={
        <>
          {t('adminPayouts.payouts.paidText')} <Money value={payout.amount} className="font-semibold" />
        </>
      }
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminPayouts.payouts.paidConfirm')}
    >
      <Field id="paid-reference" label={t('adminPayouts.payouts.reference')} error={errors.reference} hint={t('adminPayouts.payouts.referenceHint')}>
        <Input id="paid-reference" className="h-11" maxLength={PAYOUT_REFERENCE_MAX} autoComplete="off" aria-required="true" aria-invalid={Boolean(errors.reference)} {...form.register('reference')} />
      </Field>
      <Field id="paid-on" label={t('adminPayouts.payouts.paidOn')} error={errors.paid_on}>
        <Input id="paid-on" type="date" className="h-11" max={dhakaToday()} aria-required="true" aria-invalid={Boolean(errors.paid_on)} {...form.register('paid_on')} />
      </Field>
    </MoneyDialogShell>
  );
}
