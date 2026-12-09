import { Controller, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import FileUploader from '@/components/common/FileUploader';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useRecordReceiptProof } from '@/features/logistics/api';
import { ChoiceGroup } from '@/features/logistics/components/LogisticsParts';
import {
  CONFIRMATION_CODE_DIGITS,
  FILE_PROOF_METHODS,
  PROOF_FIELDS,
  PROOF_METHODS,
  emptyProofForm,
  receiptProofSchema,
  toProofFormData,
} from '@/features/logistics/schemas';
import { isApiError } from '@/lib/errors';
import { APPLICATION_FILE_RULES } from '@/lib/files';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * Proof of receipt, the step before "delivered": the six-digit code from the buyer's account (the buyer reads it out at the
 * door), or a photo, or a picture of the signature. Delivered stays off until one proof is saved. Mount only while open.
 */
export default function ReceiptProofDialog({ shipment, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const proof = useRecordReceiptProof();
  const files = useEvidenceItems();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema: receiptProofSchema(files.items.length),
    defaults: emptyProofForm,
    fields: PROOF_FIELDS,
    submit: async (values) => {
      files.begin();
      try {
        await proof.mutateAsync({
          id: shipment.id,
          formData: toProofFormData(values, files.files),
          onProgress: files.progress,
        });
        toast.success(t('logistics.proof.done'));
        onClose();
      } catch (err) {
        if (isRetryable(err)) files.failRetryable(errorMessage(err));
        else files.failReady();
        throw err;
      }
    },
  });
  const { register, control, formState } = form;
  const { errors } = formState;
  const method = useWatch({ control, name: 'method' });
  const isFile = FILE_PROOF_METHODS.includes(method);

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={t('logistics.proof.title', { number: shipment.order_number })}
      description={t('logistics.proof.help')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('logistics.proof.save')}
    >
      <Controller
        control={control}
        name="method"
        render={({ field }) => (
          <ChoiceGroup
            legend={t('logistics.proof.method')}
            name="proof-method"
            value={field.value}
            onChange={(next) => {
              field.onChange(next);
              files.reset();
            }}
            options={PROOF_METHODS.map((value) => ({
              value,
              label: t(`logistics.proof.methods.${value}`),
            }))}
            error={errorText(errors.method)}
          />
        )}
      />
      {method === 'confirmation_code' && (
        <TextField
          id="proof-code"
          inputMode="numeric"
          autoComplete="one-time-code"
          dir="ltr"
          maxLength={CONFIRMATION_CODE_DIGITS}
          label={t('logistics.proof.code')}
          hint={t('logistics.proof.codeHint', { digits: CONFIRMATION_CODE_DIGITS })}
          error={errors.code}
          className="font-mono text-2xl tracking-[0.3em]"
          {...register('code')}
        />
      )}
      {isFile && (
        <FileUploader
          label={t(`logistics.proof.fileLabel.${method}`)}
          hint={t(`logistics.proof.fileHint.${method}`)}
          accept={APPLICATION_FILE_RULES.accept}
          maxBytes={APPLICATION_FILE_RULES.maxBytes}
          maxCount={1}
          capture
          items={files.items}
          onChange={files.setItems}
          onRetry={() => onSubmit()}
          disabled={pending}
          error={errorText(errors.proof)}
        />
      )}
    </MoneyDialogShell>
  );
}
