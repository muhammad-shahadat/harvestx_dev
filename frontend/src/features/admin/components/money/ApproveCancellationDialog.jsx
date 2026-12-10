import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import Money from '@/components/common/Money';
import { Textarea } from '@/components/ui/textarea';
import { useApproveCancellation } from '@/features/admin/moneyApi';
import {
  APPROVE_CANCELLATION_FIELDS,
  approveCancellationSchema,
  emptyApproveCancellation,
  toApproveCancellationBody,
} from '@/features/admin/moneySchemas';
import Field from '@/features/listings/components/FormField';
import MoneyDialogShell, { AffectsValueField, AmountField, AmountSummary } from './MoneyDialogShell';
import { useMoneyForm } from './useMoneyForm';

/**
 * Approve a cancellation request: the refund amount (what was paid is shown, "0" cancels with no refund), whether it
 * lowers the farmer's share, and a note. The confirm text repeats the amount. The server checks it against the payment.
 */
export default function ApproveCancellationDialog({ open, onOpenChange, request }) {
  const { t } = useTranslation();
  const approve = useApproveCancellation();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: approveCancellationSchema,
    defaults: emptyApproveCancellation,
    fields: APPROVE_CANCELLATION_FIELDS,
    submit: async (values) => {
      await approve.mutateAsync({ id: request.id, ...toApproveCancellationBody(values) });
      onOpenChange(false);
    },
  });
  const { errors } = form.formState;
  const amount = useWatch({ control: form.control, name: 'refund_amount' });

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminMoney.cancellations.approveTitle', { number: request.order_number })}
      description={t('adminMoney.cancellations.approveText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminMoney.cancellations.approveConfirm')}
    >
      <p className="rounded-md bg-muted p-3 text-sm">
        {t('adminMoney.cancellations.paid')} <Money value={request.paid_total} className="font-semibold" />
      </p>
      <AmountField
        id="cancel-refund-amount"
        label={t('adminMoney.cancellations.refundAmount')}
        hint={t('adminMoney.cancellations.refundHint')}
        error={errors.refund_amount}
        register={form.register('refund_amount')}
      />
      <AmountSummary text={t('adminMoney.cancellations.willRefund')} value={amount} />
      <Controller
        control={form.control}
        name="affects_product_value"
        render={({ field }) => <AffectsValueField id="cancel-affects" checked={field.value} onChange={field.onChange} />}
      />
      <Field id="cancel-note" label={t('adminMoney.note')} error={errors.note}>
        <Textarea id="cancel-note" maxLength={500} aria-required="true" aria-invalid={Boolean(errors.note)} {...form.register('note')} />
      </Field>
    </MoneyDialogShell>
  );
}
