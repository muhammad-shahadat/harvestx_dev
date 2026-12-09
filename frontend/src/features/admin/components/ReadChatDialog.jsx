import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { TriangleAlert } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/textarea';
import { transcriptReasonSchema } from '@/features/admin/schemas';
import Field from '@/features/listings/components/FormField';
import { applyFieldErrors } from '@/lib/errors';

/**
 * Asks why staff need the whole chat, and says the read is recorded. Needs at least 10 characters (the server's rule).
 * `onSubmit(reason)` returns a promise; a 422 from the server is shown on the field or as an alert.
 */
export default function ReadChatDialog({ open, onOpenChange, onSubmit }) {
  const { t } = useTranslation();
  const form = useForm({
    resolver: zodResolver(transcriptReasonSchema),
    defaultValues: { reason: '' },
    reValidateMode: 'onChange',
  });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (!open) form.reset();
  }, [open, form]);

  async function submit({ reason }) {
    try {
      await onSubmit(reason);
    } catch (err) {
      if (!applyFieldErrors(err, form.setError, ['reason', 'report_id'])) {
        form.setError('root.server', { type: 'server', message: err?.message });
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={form.handleSubmit(submit)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('admin.reports.readChatTitle')}</DialogTitle>
            <DialogDescription>{t('admin.reports.readChatText')}</DialogDescription>
          </DialogHeader>
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>{t('admin.reports.recordedWarning')}</AlertDescription>
          </Alert>
          {errors.root?.server && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{errors.root.server.message}</AlertDescription>
            </Alert>
          )}
          <Field id="chat-reason" label={t('admin.reports.readReason')} error={errors.reason} hint={t('admin.reports.readReasonHint')}>
            <Textarea id="chat-reason" maxLength={500} aria-required="true" aria-invalid={Boolean(errors.reason)} {...form.register('reason')} />
          </Field>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={isSubmitting}>
              {t('admin.reports.readChat')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
