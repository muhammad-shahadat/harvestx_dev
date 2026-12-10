import { useMemo } from 'react';
import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import MoneyDialogShell, {
  AffectsValueField,
  AmountField,
  AmountSummary,
} from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useResolveException } from '@/features/logistics/api';
import { ChoiceGroup } from '@/features/logistics/components/LogisticsParts';
import {
  NOTES_MAX,
  REASON_MAX,
  RESOLVE_FIELDS,
  emptyResolveForm,
  resolveSchema,
  toResolveBody,
} from '@/features/logistics/schemas';

/**
 * An administrator's decision on a shipment in delivery exception: send it out again at a new time, or cancel the order with
 * the refund the administrator decides ("0" for none). The refund amount is repeated in the button's line before it is sent.
 * Only administrators see the button that opens this; the server refuses anyone else. Mount it only while it is open.
 */
export default function ResolveExceptionDialog({ shipment, onClose }) {
  const { t } = useTranslation();
  const errorText = useErrorText();
  const resolve = useResolveException();
  const schema = useMemo(() => resolveSchema(), []);
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema,
    defaults: emptyResolveForm,
    fields: RESOLVE_FIELDS,
    submit: async (values) => {
      await resolve.mutateAsync({ id: shipment.id, body: toResolveBody(values) });
      toast.success(t(`logistics.resolve.done.${values.resolution}`));
      onClose();
    },
  });
  const { register, control, formState } = form;
  const { errors } = formState;
  const resolution = useWatch({ control, name: 'resolution' });
  const amount = useWatch({ control, name: 'refund_amount' });
  const cancelling = resolution === 'cancel';

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={t('logistics.resolve.title', { number: shipment.order_number })}
      description={t('logistics.resolve.help')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t(`logistics.resolve.confirm.${resolution}`)}
      destructive={cancelling}
    >
      <Controller
        control={control}
        name="resolution"
        render={({ field }) => (
          <ChoiceGroup
            legend={t('logistics.resolve.choice')}
            name="resolve-choice"
            value={field.value}
            onChange={field.onChange}
            options={['reschedule', 'cancel'].map((value) => ({
              value,
              label: t(`logistics.resolve.options.${value}.label`),
              hint: t(`logistics.resolve.options.${value}.hint`),
            }))}
            error={errorText(errors.resolution)}
          />
        )}
      />
      <div className="space-y-2">
        <Label htmlFor="resolve-reason">{t('logistics.resolve.reason')}</Label>
        <Textarea
          id="resolve-reason"
          rows={3}
          maxLength={REASON_MAX}
          aria-required="true"
          aria-invalid={errors.reason ? true : undefined}
          {...register('reason')}
        />
        {errors.reason && (
          <p className="text-sm text-destructive-text">{errorText(errors.reason)}</p>
        )}
      </div>
      {!cancelling && (
        <TextField
          id="resolve-next"
          type="datetime-local"
          label={t('logistics.resolve.next')}
          hint={t('logistics.resolve.nextHint')}
          error={errors.rescheduled_to}
          {...register('rescheduled_to')}
        />
      )}
      {cancelling && (
        <>
          <AmountField
            id="resolve-refund"
            label={t('logistics.resolve.refund')}
            hint={t('logistics.resolve.refundHint')}
            error={errors.refund_amount}
            register={register('refund_amount')}
          />
          <AmountSummary text={t('logistics.resolve.willRefund')} value={amount} />
          <Controller
            control={control}
            name="affects_product_value"
            render={({ field }) => (
              <AffectsValueField
                id="resolve-affects"
                checked={field.value}
                onChange={field.onChange}
              />
            )}
          />
        </>
      )}
      <div className="space-y-2">
        <Label htmlFor="resolve-notes">{t('logistics.resolve.notes')}</Label>
        <Textarea id="resolve-notes" rows={2} maxLength={NOTES_MAX} {...register('notes')} />
        {errors.notes && <p className="text-sm text-destructive-text">{errorText(errors.notes)}</p>}
      </div>
    </MoneyDialogShell>
  );
}
