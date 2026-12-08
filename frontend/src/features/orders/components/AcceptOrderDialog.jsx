import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useAcceptOrder, useOrderPolicies } from '@/features/orders/api';
import PolicyVersions from '@/features/orders/components/PolicyVersions';
import { policyVersionsBody } from '@/features/orders/orderPolicies';

/**
 * The farmer accepts an order: reads the three policy versions the order is under, ticks "I have read these", and the
 * page sends those versions. A version that changed (422 POLICY_VERSION_MISMATCH) refetches the texts and asks again.
 */
export default function AcceptOrderDialog({ orderId, open, onOpenChange }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const policies = useOrderPolicies(orderId, open);
  const accept = useAcceptOrder();
  const [read, setRead] = useState(false);
  const [error, setError] = useState(null);

  const body = policyVersionsBody(policies.data);

  function close(next) {
    if (!next) {
      setRead(false);
      setError(null);
    }
    onOpenChange(next);
  }

  function confirm() {
    if (!body) return;
    setError(null);
    accept.mutate(
      { id: orderId, policyVersions: body },
      {
        onSuccess: () => {
          toast.success(t('orders.accept.done'));
          close(false);
        },
        onError: (err) => {
          setError(errorMessage(err));
          if (err.code === 'POLICY_VERSION_MISMATCH') {
            // The texts changed under the farmer: read them again and tick again.
            setRead(false);
            policies.refetch();
          } else if (err.status === 409) {
            // The order or its stock changed: the page has refetched it; the server's message says what happened.
            toast.error(errorMessage(err));
            close(false);
          }
        },
      },
    );
  }

  let content;
  if (policies.isPending) content = <Skeleton className="h-32 w-full" />;
  else if (policies.isError)
    content = <ErrorState error={policies.error} onRetry={policies.refetch} />;
  else
    content = (
      <>
        <PolicyVersions policies={policies.data} />
        {!body && (
          <Alert variant="destructive">
            <AlertDescription>{t('orders.accept.missing')}</AlertDescription>
          </Alert>
        )}
        <div className="flex items-start gap-3">
          <Checkbox
            id="accept-read"
            checked={read}
            onCheckedChange={(value) => setRead(value === true)}
            disabled={!body}
            className="mt-1 size-5"
          />
          <Label htmlFor="accept-read" className="min-h-11 leading-snug">
            {t('orders.accept.read')}
          </Label>
        </div>
      </>
    );

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('orders.accept.title')}</DialogTitle>
          <DialogDescription>{t('orders.accept.description')}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {content}
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            className="h-11"
            pending={accept.isPending}
            disabled={!read || !body}
            onClick={confirm}
          >
            {t('orders.accept.confirm')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
