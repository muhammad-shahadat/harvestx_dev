import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import FileUploader from '@/components/common/FileUploader';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useRecordPickup } from '@/features/logistics/api';
import { ChoiceGroup, CropQuantity } from '@/features/logistics/components/LogisticsParts';
import {
  GRADES,
  MAX_PICKUP_PHOTOS,
  NOTES_MAX,
  PICKUP_FIELDS,
  emptyPickupForm,
  pickupRecordSchema,
  toPickupFormData,
} from '@/features/logistics/schemas';
import { isApiError } from '@/lib/errors';
import { APPLICATION_FILE_RULES } from '@/lib/files';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * "Record pickup": what was actually collected (quantity, packages, grade), and the handover evidence: up to three photos,
 * or the farmer's acknowledgement, or both. The weight in kg is the server's to work out. A difference from the order is
 * the server's to judge: the answer says so. Mount it only while it is open.
 */
export default function PickupRecordDialog({ shipment, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const record = useRecordPickup();
  const evidence = useEvidenceItems();
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema: pickupRecordSchema(evidence.items.length),
    defaults: emptyPickupForm,
    fields: PICKUP_FIELDS,
    submit: async (values) => {
      evidence.begin();
      try {
        const result = await record.mutateAsync({
          id: shipment.id,
          formData: toPickupFormData(values, evidence.files),
          onProgress: evidence.progress,
        });
        toast.success(t('logistics.pickup.done'));
        if (result?.quantity_adjustment) toast.info(t('logistics.pickup.differs'));
        onClose();
      } catch (err) {
        if (isRetryable(err)) evidence.failRetryable(errorMessage(err));
        else evidence.failReady();
        throw err;
      }
    },
  });
  const { register, control, formState } = form;
  const { errors } = formState;

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && !pending && onClose()}
      title={t('logistics.pickup.title', { number: shipment.order_number })}
      description={t('logistics.pickup.help')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('logistics.pickup.save')}
    >
      <p className="rounded-md bg-muted p-3 text-sm">
        {t('logistics.pickup.ordered')}: <CropQuantity row={shipment} className="font-semibold" />
      </p>
      <TextField
        id="pickup-quantity"
        inputMode="decimal"
        autoComplete="off"
        label={t('logistics.pickup.quantity')}
        hint={t('logistics.pickup.quantityHint')}
        error={errors.actual_quantity}
        {...register('actual_quantity')}
      />
      <TextField
        id="pickup-packages"
        inputMode="numeric"
        autoComplete="off"
        label={t('logistics.pickup.packages')}
        error={errors.package_count}
        {...register('package_count')}
      />
      <Controller
        control={control}
        name="operator_grade"
        render={({ field }) => (
          <ChoiceGroup
            legend={t('logistics.pickup.grade')}
            name="pickup-grade"
            columns={3}
            value={field.value}
            onChange={field.onChange}
            options={GRADES.map((grade) => ({ value: grade, label: grade }))}
            error={errorText(errors.operator_grade)}
          />
        )}
      />
      <FileUploader
        label={t('logistics.pickup.photos')}
        hint={t('logistics.pickup.photosHint', { count: MAX_PICKUP_PHOTOS })}
        accept={APPLICATION_FILE_RULES.accept}
        maxBytes={APPLICATION_FILE_RULES.maxBytes}
        maxCount={MAX_PICKUP_PHOTOS}
        capture
        items={evidence.items}
        onChange={evidence.setItems}
        onRetry={() => onSubmit()}
        disabled={pending}
        error={errorText(errors.evidence)}
      />
      <div className="space-y-2">
        <div className="flex items-start gap-3">
          <Controller
            control={control}
            name="farmer_acknowledged"
            render={({ field }) => (
              <Checkbox
                id="pickup-ack"
                className="mt-1"
                checked={field.value}
                onCheckedChange={(on) => field.onChange(on === true)}
                aria-invalid={errors.farmer_acknowledged ? true : undefined}
              />
            )}
          />
          <div className="space-y-1">
            <Label htmlFor="pickup-ack">{t('logistics.pickup.ack')}</Label>
            <p className="text-sm text-muted-foreground">{t('logistics.pickup.ackHint')}</p>
          </div>
        </div>
        {errors.farmer_acknowledged && (
          <p className="text-sm text-destructive-text">{errorText(errors.farmer_acknowledged)}</p>
        )}
      </div>
      <div className="space-y-2">
        <Label htmlFor="pickup-notes">{t('logistics.pickup.notes')}</Label>
        <Textarea id="pickup-notes" rows={2} maxLength={NOTES_MAX} {...register('notes')} />
        {errors.notes && <p className="text-sm text-destructive-text">{errorText(errors.notes)}</p>}
      </div>
    </MoneyDialogShell>
  );
}
