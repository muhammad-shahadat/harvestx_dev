import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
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
import { useCreateReport } from '@/features/reports/api';
import { REPORT_REASONS } from '@/features/reports/reasons';
import { getErrorMessage } from '@/lib/errors';

/**
 * Generic report dialog. `targetType` is 'listing' | 'message' | 'user' | 'demand_request' | 'demand_offer';
 * `targetId` is the record's id. Sends POST /reports and closes itself on success.
 */
export default function ReportDialog({ open, onOpenChange, targetType, targetId }) {
  const { t } = useTranslation();
  const create = useCreateReport();
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  function handleOpenChange(next) {
    if (!next) {
      setReason('');
      setNote('');
      create.reset();
    }
    onOpenChange(next);
  }

  function submit(event) {
    event.preventDefault();
    const body = { target_type: targetType, target_id: targetId, reason };
    if (note.trim()) body.note = note.trim();
    create.mutate(body, {
      onSuccess: () => {
        toast.success(t('reports.sent'));
        handleOpenChange(false);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{t(`reports.title.${targetType}`, { defaultValue: t('reports.title.default') })}</DialogTitle>
            <DialogDescription>{t('reports.help')}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('reports.reason')}</legend>
            <RadioGroup value={reason} onValueChange={setReason}>
              {REPORT_REASONS.map((value) => (
                <div key={value} className="flex min-h-11 items-center gap-3">
                  <RadioGroupItem value={value} id={`report-reason-${value}`} />
                  <Label htmlFor={`report-reason-${value}`} className="flex-1">
                    {t(`reports.reasons.${value}`)}
                  </Label>
                </div>
              ))}
            </RadioGroup>
          </fieldset>
          <div className="space-y-2">
            <Label htmlFor="report-note">{t('reports.note')}</Label>
            <Textarea id="report-note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
          </div>
          {create.isError && (
            <Alert variant="destructive">
              <AlertDescription>{getErrorMessage(create.error, t)}</AlertDescription>
            </Alert>
          )}
          <DialogFooter className="gap-2 sm:gap-2">
            <Button type="button" variant="outline" className="h-11" onClick={() => handleOpenChange(false)}>
              {t('common.cancel')}
            </Button>
            <LoadingButton type="submit" className="h-11" pending={create.isPending} disabled={!reason}>
              {t('reports.send')}
            </LoadingButton>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
