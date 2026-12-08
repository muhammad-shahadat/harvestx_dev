import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useErrorText } from '@/features/auth/useErrorText';
import { useAddComplaintResponse } from '@/features/complaints/api';
import EvidenceUploader from '@/features/complaints/components/EvidenceUploader';
import {
  COMPLAINT_TEXT_MAX,
  RESPONSE_FORM_FIELDS,
  emptyResponseForm,
  responseSchema,
  toResponseFormData,
} from '@/features/complaints/schemas';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { applyFieldErrors, isApiError } from '@/lib/errors';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * The reply box of an open complaint: text and optional photos (one request, one progress bar). The farmer answers the
 * report here; the buyer may add to it. `role` is the caller's role on the order and picks the help line.
 */
export default function ComplaintReplyForm({ complaintId, role }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const add = useAddComplaintResponse();
  const evidence = useEvidenceItems();
  const [formError, setFormError] = useState(null);
  const [last, setLast] = useState(null);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(responseSchema),
    defaultValues: emptyResponseForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  function send(values) {
    setLast(values);
    setFormError(null);
    evidence.begin();
    add.mutate(
      { id: complaintId, formData: toResponseFormData(values, evidence.files), onProgress: evidence.progress },
      {
        onSuccess: () => {
          toast.success(t('complaints.reply.done'));
          reset(emptyResponseForm);
          evidence.reset();
        },
        onError: (err) => {
          if (isRetryable(err)) {
            evidence.failRetryable(errorMessage(err));
            return;
          }
          evidence.failReady();
          if (err.status === 422 && applyFieldErrors(err, setError, RESPONSE_FORM_FIELDS)) return;
          // 409 COMPLAINT_ALREADY_RESOLVED: the complaint was read again, so this box disappears.
          setFormError(errorMessage(err));
        },
      },
    );
  }

  const busy = add.isPending;
  const alert = formError ?? errors.root?.server?.message;
  const body = useWatch({ control, name: 'body' });

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('complaints.reply.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={handleSubmit(send)} className="space-y-4">
          <p className="text-sm text-muted-foreground">{t(`complaints.reply.help.${role}`)}</p>
          <div className="space-y-2">
            <Label htmlFor="complaint-reply">{t('complaints.reply.label')}</Label>
            <Textarea
              id="complaint-reply"
              rows={4}
              maxLength={COMPLAINT_TEXT_MAX}
              disabled={busy}
              aria-invalid={errors.body ? true : undefined}
              {...register('body')}
            />
            <div className="flex justify-between gap-3 text-sm">
              <p className="text-destructive-text">{errorText(errors.body)}</p>
              <p className="text-muted-foreground tabular-nums">
                {(body ?? '').length}/{COMPLAINT_TEXT_MAX}
              </p>
            </div>
          </div>
          <EvidenceUploader
            items={evidence.items}
            onChange={evidence.setItems}
            onRetry={() => last && send(last)}
            disabled={busy}
            error={errorText(errors.evidence)}
          />
          {alert && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
            </Alert>
          )}
          <LoadingButton type="submit" className="h-11 w-full sm:w-auto" pending={busy}>
            {t('complaints.reply.send')}
          </LoadingButton>
        </form>
      </CardContent>
    </Card>
  );
}
