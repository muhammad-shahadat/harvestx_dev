import { useEffect } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { Controller, useForm } from 'react-hook-form';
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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { REPORT_RESOLUTIONS, resolveReportSchema } from '@/features/admin/schemas';
import Field from '@/features/listings/components/FormField';
import { applyFieldErrors } from '@/lib/errors';

/** Closes a report: what was decided, and a short outcome the reporter reads. `onSubmit({ status, outcome })` returns a promise. */
export default function ResolveReportDialog({ open, onOpenChange, onSubmit }) {
  const { t } = useTranslation();
  const form = useForm({
    resolver: zodResolver(resolveReportSchema),
    defaultValues: { status: 'action_taken', outcome: '' },
    reValidateMode: 'onChange',
  });
  const { errors, isSubmitting } = form.formState;

  useEffect(() => {
    if (!open) form.reset();
  }, [open, form]);

  async function submit(values) {
    try {
      await onSubmit(values);
    } catch (err) {
      if (!applyFieldErrors(err, form.setError, ['status', 'outcome'])) {
        form.setError('root.server', { type: 'server', message: err?.message });
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={form.handleSubmit(submit)} noValidate className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t('admin.reports.resolveTitle')}</DialogTitle>
            <DialogDescription>{t('admin.reports.resolveText')}</DialogDescription>
          </DialogHeader>
          {errors.root?.server && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{errors.root.server.message}</AlertDescription>
            </Alert>
          )}
          <Controller
            control={form.control}
            name="status"
            render={({ field }) => (
              <RadioGroup value={field.value} onValueChange={field.onChange} aria-label={t('admin.reports.resolution')} className="gap-2">
                {REPORT_RESOLUTIONS.map((value) => (
                  <div key={value} className="flex min-h-11 items-center gap-3 rounded-lg border px-3">
                    <RadioGroupItem value={value} id={`resolution-${value}`} />
                    <Label htmlFor={`resolution-${value}`} className="flex-1 py-3">
                      {t(`admin.reports.resolutions.${value}`)}
                    </Label>
                  </div>
                ))}
              </RadioGroup>
            )}
          />
          <Field id="report-outcome" label={t('admin.reports.outcomeLabel')} error={errors.outcome} hint={t('admin.reports.outcomeHint')}>
            <Textarea id="report-outcome" maxLength={1000} aria-required="true" aria-invalid={Boolean(errors.outcome)} {...form.register('outcome')} />
          </Field>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => onOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={isSubmitting}>
              {t('admin.reports.resolve')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
