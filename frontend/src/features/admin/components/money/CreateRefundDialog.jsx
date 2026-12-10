import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Textarea } from '@/components/ui/textarea';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCreateRefund } from '@/features/admin/moneyApi';
import {
  CREATE_REFUND_FIELDS,
  DIRECT_REFUND_CATEGORIES,
  createRefundSchema,
  emptyCreateRefund,
  toCreateRefundBody,
} from '@/features/admin/moneySchemas';
import Field from '@/features/listings/components/FormField';
import MoneyDialogShell, { AffectsValueField, AmountField, AmountSummary } from './MoneyDialogShell';
import { useMoneyForm } from './useMoneyForm';

/**
 * Create a refund (amount, reason, category, affects product value) against one payment. The payment id comes from the
 * order page ("Refund this payment") or is typed from a late-payment row; the server checks it against what was paid.
 */
export default function CreateRefundDialog({ open, onOpenChange, paymentId = '', category = 'other' }) {
  const { t } = useTranslation();
  const create = useCreateRefund();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: createRefundSchema,
    defaults: { ...emptyCreateRefund, payment_id: paymentId, category },
    fields: CREATE_REFUND_FIELDS,
    submit: async (values) => {
      await create.mutateAsync(toCreateRefundBody(values));
      onOpenChange(false);
    },
  });
  const { errors } = form.formState;
  const amount = useWatch({ control: form.control, name: 'amount' });

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminMoney.refunds.createTitle')}
      description={t('adminMoney.refunds.createText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminMoney.refunds.createConfirm')}
    >
      <Field id="refund-payment" label={t('adminMoney.refunds.paymentId')} error={errors.payment_id}>
        <Input
          id="refund-payment"
          className="h-11"
          autoComplete="off"
          readOnly={Boolean(paymentId)}
          aria-required="true"
          aria-invalid={Boolean(errors.payment_id)}
          {...form.register('payment_id')}
        />
      </Field>
      <AmountField
        id="refund-amount"
        label={t('adminMoney.refunds.amount')}
        hint={t('adminMoney.refunds.amountHint')}
        error={errors.amount}
        register={form.register('amount')}
      />
      <AmountSummary text={t('adminMoney.refunds.willCreate')} value={amount} />
      <Controller
        control={form.control}
        name="category"
        render={({ field }) => (
          <Field id="refund-category" label={t('adminMoney.refunds.category')} error={errors.category}>
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="refund-category" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DIRECT_REFUND_CATEGORIES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`adminMoney.refunds.categories.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        )}
      />
      <Controller
        control={form.control}
        name="affects_product_value"
        render={({ field }) => <AffectsValueField id="refund-affects" checked={field.value} onChange={field.onChange} />}
      />
      <Field id="refund-reason" label={t('common.reason')} error={errors.reason}>
        <Textarea id="refund-reason" maxLength={500} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
      </Field>
    </MoneyDialogShell>
  );
}
