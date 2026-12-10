import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import FileUploader from '@/components/common/FileUploader';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useRecordFailedAttempt } from '@/features/logistics/api';
import { attemptKindFor } from '@/features/logistics/logisticsRules';
import {
  ATTEMPT_FIELDS,
  REASON_MAX,
  emptyAttemptForm,
  failedAttemptSchema,
  toAttemptFormData,
} from '@/features/logistics/schemas';
import { isApiError } from '@/lib/errors';
import { APPLICATION_FILE_RULES } from '@/lib/files';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * A failed attempt: nobody at the farm (pickup) or nobody to receive the goods (delivery). A reason, an optional photo and
 * the next time to try. The next time is needed unless this was the last attempt the order allows; the server decides and
 * its message lands on that field. Mount it only while it is open.
 */
export default function FailedAttemptDialog({ shipment, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const kind = attemptKindFor(shipment);
  const record = useRecordFailedAttempt();
  const evidence = useEvidenceItems();
  const schema = useMemo(() => failedAttemptSchema(), []);
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema,
    defaults: emptyAttemptForm(kind),
    fields: ATTEMPT_FIELDS,
    submit: async (values) => {
      evidence.begin();
      try {
        const result = await record.mutateAsync({
          id: shipment.id,
          formData: toAttemptFormData(values, evidence.files),
          onProgress: evidence.progress,
        });
        toast.success(t('logistics.attempt.done'));
        if (result?.shipment?.status === 'delivery_exception')
          toast.info(t('logistics.attempt.nowException'));
        onClose();
      } catch (err) {
        if (isRetryable(err)) evidence.failRetryable(errorMessage(err));
        else evidence.failReady();
        throw err;
      }
    },
  });
  const { register, formState } = form;
  const { errors } = formState;

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={t(`logistics.attempt.title.${kind}`, { number: shipment.order_number })}
      description={t(`logistics.attempt.help.${kind}`)}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('logistics.attempt.save')}
    >
      <div className="space-y-2">
        <Label htmlFor="attempt-reason">{t('logistics.attempt.reason')}</Label>
        <Textarea
          id="attempt-reason"
          rows={3}
          maxLength={REASON_MAX}
          aria-required="true"
          aria-invalid={errors.reason ? true : undefined}
          {...register('reason')}
        />
        {errors.reason && (
          <p className="text-sm text-destructive-text">{errorText(errors.reason)}</p>
        )}
        <p className="text-sm text-muted-foreground">{t('logistics.attempt.reasonHint')}</p>
      </div>
      <TextField
        id="attempt-next"
        type="datetime-local"
        label={t('logistics.attempt.next')}
        hint={t('logistics.attempt.nextHint')}
        error={errors.rescheduled_to}
        {...register('rescheduled_to')}
      />
      <FileUploader
        label={t('logistics.attempt.photo')}
        hint={t('logistics.attempt.photoHint')}
        accept={APPLICATION_FILE_RULES.accept}
        maxBytes={APPLICATION_FILE_RULES.maxBytes}
        maxCount={1}
        capture
        items={evidence.items}
        onChange={evidence.setItems}
        onRetry={() => onSubmit()}
        disabled={pending}
        error={errorText(errors.evidence)}
      />
    </MoneyDialogShell>
  );
}
