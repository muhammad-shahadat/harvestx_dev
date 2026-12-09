import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Textarea } from '@/components/ui/textarea';
import { useAdminCancelOrder } from '@/features/admin/moneyApi';
import {
  ADMIN_CANCEL_FIELDS,
  adminCancelSchema,
  emptyAdminCancel,
  isPaidOrder,
  toAdminCancelBody,
} from '@/features/admin/moneySchemas';
import Field from '@/features/listings/components/FormField';
import MoneyDialogShell, { AffectsValueField, AmountField, AmountSummary } from './MoneyDialogShell';
import { useMoneyForm } from './useMoneyForm';

/**
 * Cancel the order of a suspended or banned user. A reason is always needed. For an order that is paid, the amount going
 * back to the buyer is asked for and repeated in the summary; before payment nothing is refunded.
 */
export default function AdminCancelOrderDialog({ open, onOpenChange, order }) {
  const { t } = useTranslation();
  const cancel = useAdminCancelOrder();
  const paid = isPaidOrder(order);
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: adminCancelSchema,
    defaults: emptyAdminCancel,
    fields: ADMIN_CANCEL_FIELDS,
    submit: async (values) => {
      await cancel.mutateAsync({ id: order.id, ...toAdminCancelBody(values, paid) });
      onOpenChange(false);
    },
  });
  const { errors } = form.formState;
  const amount = useWatch({ control: form.control, name: 'refund_amount' });

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminMoney.orders.cancelTitle', { number: order.order_number })}
      description={t(paid ? 'adminMoney.orders.cancelPaidText' : 'adminMoney.orders.cancelText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminMoney.orders.cancelConfirm')}
      destructive
    >
      {paid && (
        <>
          <AmountField
            id="order-cancel-amount"
            label={t('adminMoney.orders.refundAmount')}
            hint={t('adminMoney.orders.refundHint')}
            error={errors.refund_amount}
            register={form.register('refund_amount')}
          />
          <AmountSummary text={t('adminMoney.orders.willRefund')} value={amount} />
          <Controller
            control={form.control}
            name="affects_product_value"
            render={({ field }) => <AffectsValueField id="order-cancel-affects" checked={field.value} onChange={field.onChange} />}
          />
        </>
      )}
      <Field id="order-cancel-reason" label={t('common.reason')} error={errors.reason}>
        <Textarea id="order-cancel-reason" maxLength={500} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
      </Field>
    </MoneyDialogShell>
  );
}
