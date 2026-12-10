import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import Money from '@/components/common/Money';
import Quantity from '@/components/common/Quantity';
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
import { useApproveExcess, useDeclineExcess } from '@/features/fulfilment/api';

/**
 * The goods collected were more than ordered, beyond the allowed difference. The buyer decides: pay for the extra (the
 * order then covers the collected quantity and the difference is paid before it ships) or decline (only the ordered
 * quantity ships). Ordered, collected and the extra amount are the server's (`quantity_adjustment`); nothing is added
 * up here. `onApproved` runs after the order was read again, to move on to paying the difference.
 */
export default function ExcessDecisionDialog({ adjustment, unit, open, onOpenChange, onApproved }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const approve = useApproveExcess();
  const decline = useDeclineExcess();
  const busy = approve.isPending || decline.isPending;

  function failed(err) {
    // A 409 means it was decided, or the goods already left: the page has read the order again.
    toast.error(errorMessage(err));
    onOpenChange(false);
  }

  function onApprove() {
    approve.mutate(adjustment.id, {
      onSuccess: () => {
        toast.success(t('fulfilment.excess.approved'));
        onApproved?.();
      },
      onError: failed,
    });
  }

  function onDecline() {
    decline.mutate(adjustment.id, {
      onSuccess: () => {
        toast.success(t('fulfilment.excess.declined'));
        onOpenChange(false);
      },
      onError: failed,
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !busy && onOpenChange(next)}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('fulfilment.excess.title')}</DialogTitle>
          <DialogDescription>{t('fulfilment.excess.description')}</DialogDescription>
        </DialogHeader>
        {adjustment && (
          <KeyValueList
            items={[
              {
                label: t('fulfilment.excess.ordered'),
                value: <Quantity value={adjustment.ordered_qty} unit={unit} />,
              },
              {
                label: t('fulfilment.excess.collected'),
                value: <Quantity value={adjustment.actual_qty} unit={unit} />,
              },
              {
                label: t('fulfilment.excess.extraCharge'),
                value: adjustment.extra_charge ? <Money value={adjustment.extra_charge} /> : null,
              },
            ]}
          />
        )}
        <div className="space-y-3 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">{t('fulfilment.excess.approveLabel')}</strong>{' '}
            {t('fulfilment.excess.approveHelp')}
          </p>
          <p>
            <strong className="text-foreground">{t('fulfilment.excess.declineLabel')}</strong>{' '}
            {t('fulfilment.excess.declineHelp')}
          </p>
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-11"
            disabled={busy}
            onClick={onDecline}
          >
            {decline.isPending ? t('common.loading') : t('fulfilment.excess.declineLabel')}
          </Button>
          <LoadingButton
            type="button"
            className="h-11"
            pending={approve.isPending}
            disabled={busy}
            onClick={onApprove}
          >
            {t('fulfilment.excess.approveLabel')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
