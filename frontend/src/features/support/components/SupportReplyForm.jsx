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
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useAddSupportMessage } from '@/features/support/api';
import SupportUploader from '@/features/support/components/SupportUploader';
import {
  SUPPORT_BODY_MAX,
  SUPPORT_REPLY_FIELDS,
  emptySupportReplyForm,
  supportReplySchema,
  toSupportReplyFormData,
} from '@/features/support/schemas';
import { applyFieldErrors, isApiError } from '@/lib/errors';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/** The reply box of a request that is not closed: text and optional pictures in one request, one progress bar. */
export default function SupportReplyForm({ requestId }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const add = useAddSupportMessage();
  const files = useEvidenceItems();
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
    resolver: zodResolver(supportReplySchema),
    defaultValues: emptySupportReplyForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  function send(values) {
    setLast(values);
    setFormError(null);
    files.begin();
    add.mutate(
      { id: requestId, formData: toSupportReplyFormData(values, files.files), onProgress: files.progress },
      {
        onSuccess: () => {
          toast.success(t('support.reply.done'));
          reset(emptySupportReplyForm);
          files.reset();
        },
        onError: (err) => {
          if (isRetryable(err)) {
            files.failRetryable(errorMessage(err));
            return;
          }
          files.failReady();
          if (err.status === 422 && applyFieldErrors(err, setError, SUPPORT_REPLY_FIELDS)) return;
          // 409 SUPPORT_REQUEST_CLOSED: the request is read again, so this box disappears.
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
        <CardTitle className="text-lg">{t('support.reply.title')}</CardTitle>
      </CardHeader>
      <CardContent>
        <form noValidate onSubmit={handleSubmit(send)} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="support-reply">{t('support.reply.label')}</Label>
            <Textarea
              id="support-reply"
              rows={4}
              maxLength={SUPPORT_BODY_MAX}
              disabled={busy}
              aria-invalid={errors.body ? true : undefined}
              {...register('body')}
            />
            <div className="flex justify-between gap-3 text-sm">
              <p className="text-destructive-text">{errorText(errors.body)}</p>
              <p className="text-muted-foreground tabular-nums">
                {(body ?? '').length}/{SUPPORT_BODY_MAX}
              </p>
            </div>
          </div>
          <SupportUploader
            items={files.items}
            onChange={files.setItems}
            onRetry={() => last && send(last)}
            disabled={busy}
            error={errorText(errors.attachments)}
          />
          {alert && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
            </Alert>
          )}
          <LoadingButton type="submit" className="h-11 w-full sm:w-auto" pending={busy}>
            {t('support.reply.send')}
          </LoadingButton>
        </form>
      </CardContent>
    </Card>
  );
}
