import { useTranslation } from 'react-i18next';
import ErrorState from '@/components/common/ErrorState';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { useStaffSettlement } from '@/features/admin/payoutApi';
import CreatePayoutDialog from '@/features/admin/components/payouts/CreatePayoutDialog';

/**
 * Retry a failed or reversed payout. A new payout goes against the order's CURRENT statement, so that is read first (the old
 * payout may belong to an older version); then the normal create dialog opens with `retry_of_id`.
 */
export default function RetryPayoutDialog({ payout, onClose }) {
  const { t } = useTranslation();
  const query = useStaffSettlement(payout?.order_id, Boolean(payout));
  if (!payout) return null;
  if (query.data) {
    return <CreatePayoutDialog open onOpenChange={(next) => !next && onClose()} settlement={query.data} retryOf={payout} />;
  }
  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('adminPayouts.payouts.retryLoading')}</DialogTitle>
          <DialogDescription>{t('adminPayouts.payouts.retryText')}</DialogDescription>
        </DialogHeader>
        {query.isError ? <ErrorState error={query.error} onRetry={query.refetch} /> : <Skeleton className="h-24 w-full" />}
      </DialogContent>
    </Dialog>
  );
}
