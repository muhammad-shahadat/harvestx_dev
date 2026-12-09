import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { useResolveComplaint } from '@/features/admin/moneyApi';
import {
  COMPLAINT_OUTCOMES,
  OUTCOMES_WITH_AMOUNT,
  RESOLVE_COMPLAINT_FIELDS,
  emptyResolveComplaint,
  resolveComplaintSchema,
  toResolveComplaintBody,
} from '@/features/admin/moneySchemas';
import Field from '@/features/listings/components/FormField';
import MoneyDialogShell, { AffectsValueField, AmountField, AmountSummary } from './MoneyDialogShell';
import { useMoneyForm } from './useMoneyForm';

/**
 * Close a complaint: the outcome (rejected, adjustment, partial refund, full refund), an amount where the outcome takes
 * one, and the reason both sides read. A full refund takes no amount: the server works out the parts from the payments.
 */
export default function ResolveComplaintDialog({ open, onOpenChange, complaint, onResolved }) {
  const { t } = useTranslation();
  const resolve = useResolveComplaint();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: resolveComplaintSchema,
    defaults: emptyResolveComplaint,
    fields: RESOLVE_COMPLAINT_FIELDS,
    submit: async (values) => {
      const result = await resolve.mutateAsync({ id: complaint.id, ...toResolveComplaintBody(values) });
      onOpenChange(false);
      onResolved?.(result);
    },
  });
  const { errors } = form.formState;
  const [outcome, amount] = useWatch({ control: form.control, name: ['outcome', 'amount'] });
  const withAmount = OUTCOMES_WITH_AMOUNT.includes(outcome);

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminMoney.complaints.resolveTitle', { number: complaint.order_number })}
      description={t('adminMoney.complaints.resolveText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminMoney.complaints.resolveConfirm')}
    >
      <Controller
        control={form.control}
        name="outcome"
        render={({ field }) => (
          <RadioGroup value={field.value} onValueChange={field.onChange} aria-label={t('adminMoney.complaints.outcome')} className="gap-2">
            {COMPLAINT_OUTCOMES.map((value) => (
              <div key={value} className="flex min-h-11 items-start gap-3 rounded-lg border px-3 py-2">
                <RadioGroupItem value={value} id={`outcome-${value}`} className="mt-1" />
                <Label htmlFor={`outcome-${value}`} className="flex-1 flex-col items-start gap-0.5">
                  <span>{t(`complaints.resolution.outcome.${value}`)}</span>
                  <span className="text-sm font-normal text-muted-foreground">{t(`adminMoney.complaints.outcomeHelp.${value}`)}</span>
                </Label>
              </div>
            ))}
          </RadioGroup>
        )}
      />
      {withAmount && (
        <>
          <AmountField
            id="complaint-amount"
            label={t(`adminMoney.complaints.amount.${outcome}`)}
            error={errors.amount}
            register={form.register('amount')}
          />
          <AmountSummary text={t(`adminMoney.complaints.willTake.${outcome}`)} value={amount} />
        </>
      )}
      {outcome === 'partial_refund' && (
        <Controller
          control={form.control}
          name="affects_product_value"
          render={({ field }) => <AffectsValueField id="complaint-affects" checked={field.value} onChange={field.onChange} />}
        />
      )}
      <Field id="complaint-reason" label={t('adminMoney.complaints.reasonLabel')} error={errors.reason} hint={t('adminMoney.complaints.reasonHint')}>
        <Textarea id="complaint-reason" maxLength={500} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
      </Field>
    </MoneyDialogShell>
  );
}
