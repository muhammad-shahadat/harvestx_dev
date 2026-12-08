import { useEffect } from 'react';
import { TriangleAlert } from 'lucide-react';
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
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useIssueReceiptCode } from '@/features/fulfilment/api';

/**
 * "Show this code to the delivery person." The server keeps only a hash of the code, so it is shown once: it lives in
 * this component's mutation state only, is dropped when the dialog closes or the page is left, and is never put in a
 * cache, the URL or storage. A new code replaces the old one, which the dialog says before asking for it.
 */
export default function ReceiptCodeDialog({ orderId, open, onOpenChange }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const issue = useIssueReceiptCode();
  const { reset } = issue;
  const code = issue.data?.code;

  // Leaving the page drops the code with the component; closing the dialog drops it too.
  useEffect(() => reset, [reset]);

  function close(next) {
    if (!next) reset();
    onOpenChange(next);
  }

  function getCode() {
    issue.mutate(orderId, {
      onError: (err) => {
        toast.error(errorMessage(err));
        close(false);
      },
    });
  }

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('fulfilment.receipt.title')}</DialogTitle>
          <DialogDescription>
            {code ? t('fulfilment.receipt.shownHelp') : t('fulfilment.receipt.help')}
          </DialogDescription>
        </DialogHeader>
        {code ? (
          <div className="space-y-3 text-center">
            <p
              dir="ltr"
              data-testid="receipt-code"
              aria-label={t('fulfilment.receipt.codeLabel')}
              className="rounded-lg border bg-muted py-6 font-mono text-5xl font-bold tracking-[0.3em] tabular-nums"
            >
              {code}
            </p>
            <p className="text-sm text-muted-foreground">{t('fulfilment.receipt.onceOnly')}</p>
          </div>
        ) : (
          <Alert>
            <TriangleAlert aria-hidden="true" />
            <AlertDescription>{t('fulfilment.receipt.replaces')}</AlertDescription>
          </Alert>
        )}
        <DialogFooter className="gap-2 sm:gap-2">
          {code ? (
            <Button type="button" className="h-11" onClick={() => close(false)}>
              {t('fulfilment.receipt.done')}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" className="h-11" onClick={() => close(false)}>
                {t('common.cancel')}
              </Button>
              <LoadingButton type="button" className="h-11" pending={issue.isPending} onClick={getCode}>
                {t('fulfilment.receipt.get')}
              </LoadingButton>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
