import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import LoadingButton from '@/components/common/LoadingButton';
import PageHeader from '@/components/common/PageHeader';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useCreateSupportRequest } from '@/features/support/api';
import SupportUploader from '@/features/support/components/SupportUploader';
import {
  SUPPORT_BODY_MAX,
  SUPPORT_REQUEST_FIELDS,
  SUPPORT_SUBJECT_MAX,
  emptySupportRequestForm,
  linkId,
  supportRequestSchema,
  toSupportRequestFormData,
} from '@/features/support/schemas';
import { applyFieldErrors, isApiError } from '@/lib/errors';

const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * /support/new?order=&conversation=: a new request with a subject, a message and optional pictures. `order` or
 * `conversation` (the user's own, from "Get help") links the request to it; the server refuses anything else with 404.
 */
export default function NewSupportRequestPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const create = useCreateSupportRequest();
  const files = useEvidenceItems();
  const [formError, setFormError] = useState(null);
  const [last, setLast] = useState(null);
  const links = { orderId: linkId(params.get('order')), conversationId: linkId(params.get('conversation')) };

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(supportRequestSchema),
    defaultValues: emptySupportRequestForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const body = useWatch({ control, name: 'body' });

  function send(values) {
    setLast(values);
    setFormError(null);
    files.begin();
    create.mutate(
      { formData: toSupportRequestFormData(values, files.files, links), onProgress: files.progress },
      {
        onSuccess: (request) => {
          toast.success(t('support.form.done'));
          navigate(`/support/${request.id}`, { replace: true });
        },
        onError: (err) => {
          if (isRetryable(err)) {
            files.failRetryable(errorMessage(err));
            return;
          }
          files.failReady();
          if (err.status === 422 && applyFieldErrors(err, setError, SUPPORT_REQUEST_FIELDS)) return;
          setFormError(errorMessage(err));
        },
      },
    );
  }

  const busy = create.isPending;
  const alert = formError ?? errors.root?.server?.message;
  const linked = links.orderId ? 'order' : links.conversationId ? 'chat' : null;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('support.form.title')} subtitle={t('support.form.subtitle')} backTo="/support" />
      <form noValidate onSubmit={handleSubmit(send)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('support.form.detailsTitle')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {linked && <p className="text-sm text-muted-foreground">{t(`support.form.linked.${linked}`)}</p>}
            <TextField
              id="support-subject"
              label={t('support.form.subject')}
              maxLength={SUPPORT_SUBJECT_MAX}
              autoComplete="off"
              disabled={busy}
              error={errors.subject}
              {...register('subject')}
            />
            <div className="space-y-2">
              <Label htmlFor="support-body">{t('support.form.message')}</Label>
              <Textarea
                id="support-body"
                rows={6}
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
          </CardContent>
        </Card>
        {alert && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
          </Alert>
        )}
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button asChild type="button" variant="outline" className="h-11">
            <Link to="/support">{t('common.cancel')}</Link>
          </Button>
          <LoadingButton type="submit" className="h-11" pending={busy}>
            {t('support.form.submit')}
          </LoadingButton>
        </div>
      </form>
    </div>
  );
}
