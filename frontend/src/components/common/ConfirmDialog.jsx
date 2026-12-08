import { useState } from 'react';
import { useTranslation } from 'react-i18next';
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
import { Textarea } from '@/components/ui/textarea';
import LoadingButton from '@/components/common/LoadingButton';

/**
 * Says what will happen, then asks. With `requireReason` a reason is needed before the confirm button works,
 * and `onConfirm` gets the text. With `askReason` the field is shown but optional (`onConfirm` gets the text or undefined). `onConfirm` may return a promise; the dialog stays open and shows a spinner meanwhile.
 * The caller closes it (`onOpenChange(false)`) when the action succeeds.
 */
export default function ConfirmDialog({
  open,
  onOpenChange,
  title,
  description,
  confirmText,
  destructive = false,
  requireReason = false,
  askReason = false,
  reasonLabel,
  reasonMaxLength = 500,
  pending = false,
  onConfirm,
}) {
  const { t } = useTranslation();
  const [reason, setReason] = useState('');
  const trimmed = reason.trim();
  const blocked = requireReason && trimmed.length === 0;

  function handleOpenChange(next) {
    if (!next) setReason('');
    onOpenChange(next);
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        {(requireReason || askReason) && (
          <div className="space-y-2">
            <Label htmlFor="confirm-reason">{reasonLabel ?? t('common.reason')}</Label>
            <Textarea
              id="confirm-reason"
              value={reason}
              maxLength={reasonMaxLength}
              onChange={(e) => setReason(e.target.value)}
              aria-required={requireReason}
            />
          </div>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={() => handleOpenChange(false)}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            className="h-11"
            variant={destructive ? 'destructive' : 'default'}
            pending={pending}
            disabled={blocked}
            onClick={() => onConfirm(requireReason || askReason ? trimmed || undefined : undefined)}
          >
            {confirmText ?? t('common.confirm')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
