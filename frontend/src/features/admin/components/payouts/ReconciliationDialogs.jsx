import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useCreateReconciliationItem, useResolveReconciliationItem } from '@/features/admin/payoutApi';
import {
  CREATE_RECONCILIATION_FIELDS,
  PROVIDER_REF_MAX,
  RECONCILIATION_TEXT_MAX,
  RECORD_TYPES,
  createReconciliationSchema,
  emptyReconciliation,
  resolveReconciliationSchema,
  toReconciliationBody,
} from '@/features/admin/payoutSchemas';
import MoneyDialogShell, { AmountField } from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import Field from '@/features/listings/components/FormField';

/** Record that our payment, refund or payout does not match the provider's. The server reads our own amount from the record. */
export function RecordDiscrepancyDialog({ open, onOpenChange }) {
  const { t } = useTranslation();
  const create = useCreateReconciliationItem();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open,
    schema: createReconciliationSchema,
    defaults: emptyReconciliation,
    fields: CREATE_RECONCILIATION_FIELDS,
    submit: async (values) => {
      await create.mutateAsync(toReconciliationBody(values));
      onOpenChange(false);
    },
  });
  const { errors } = form.formState;

  return (
    <MoneyDialogShell
      open={open}
      onOpenChange={onOpenChange}
      title={t('adminPayouts.reconciliation.createTitle')}
      description={t('adminPayouts.reconciliation.createText')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminPayouts.reconciliation.createConfirm')}
    >
      <Field id="rec-type" label={t('adminPayouts.reconciliation.recordType')} error={errors.record_type}>
        <Controller
          control={form.control}
          name="record_type"
          render={({ field }) => (
            <Select value={field.value} onValueChange={field.onChange}>
              <SelectTrigger id="rec-type" className="h-11 w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {RECORD_TYPES.map((value) => (
                  <SelectItem key={value} value={value}>
                    {t(`adminPayouts.reconciliation.types.${value}`)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </Field>
      <Field id="rec-id" label={t('adminPayouts.reconciliation.recordId')} error={errors.record_id} hint={t('adminPayouts.reconciliation.recordIdHint')}>
        <Input id="rec-id" className="h-11" dir="ltr" autoComplete="off" aria-required="true" aria-invalid={Boolean(errors.record_id)} {...form.register('record_id')} />
      </Field>
      <Field id="rec-ref" label={t('adminPayouts.reconciliation.providerRef')} error={errors.provider_ref}>
        <Input id="rec-ref" className="h-11" maxLength={PROVIDER_REF_MAX} autoComplete="off" aria-invalid={Boolean(errors.provider_ref)} {...form.register('provider_ref')} />
      </Field>
      <AmountField id="rec-amount" label={t('adminPayouts.reconciliation.providerAmount')} error={errors.provider_amount} register={form.register('provider_amount')} hint={t('adminPayouts.reconciliation.providerAmountHint')} />
      <Field id="rec-note" label={t('adminPayouts.reconciliation.discrepancy')} error={errors.discrepancy}>
        <Textarea id="rec-note" maxLength={RECONCILIATION_TEXT_MAX} aria-required="true" aria-invalid={Boolean(errors.discrepancy)} {...form.register('discrepancy')} />
      </Field>
    </MoneyDialogShell>
  );
}

/** Close an open item with a note saying what was found or done. */
export function ResolveItemDialog({ item, onClose }) {
  const { t } = useTranslation();
  const resolve = useResolveReconciliationItem();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: Boolean(item),
    schema: resolveReconciliationSchema,
    defaults: { resolution_note: '' },
    fields: ['resolution_note'],
    submit: async (values) => {
      await resolve.mutateAsync({ id: item.id, resolution_note: values.resolution_note.trim() });
      onClose();
    },
  });
  const { errors } = form.formState;

  return (
    <MoneyDialogShell
      open={Boolean(item)}
      onOpenChange={(next) => !next && onClose()}
      title={t('adminPayouts.reconciliation.resolveTitle')}
      description={item?.discrepancy}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('adminPayouts.reconciliation.resolveConfirm')}
    >
      <Field id="rec-resolution" label={t('adminPayouts.reconciliation.note')} error={errors.resolution_note} hint={t('adminPayouts.reconciliation.noteHint')}>
        <Textarea id="rec-resolution" maxLength={RECONCILIATION_TEXT_MAX} aria-required="true" aria-invalid={Boolean(errors.resolution_note)} {...form.register('resolution_note')} />
      </Field>
    </MoneyDialogShell>
  );
}
