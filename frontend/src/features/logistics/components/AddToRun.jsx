import { useState } from 'react';
import { Link } from 'react-router';
import { Truck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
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
import { Skeleton } from '@/components/ui/skeleton';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useAddRunOrder, useLogisticsOrders, useRuns } from '@/features/logistics/api';
import { CropQuantity, Place } from '@/features/logistics/components/LogisticsParts';
import { runnableOrders } from '@/features/logistics/logisticsRules';
import { useLang } from '@/hooks/useLang';
import { formatDate, pickName, toLocaleDigits } from '@/lib/format';

function PickList({ legend, children }) {
  return (
    <fieldset className="space-y-2">
      <legend className="sr-only">{legend}</legend>
      <div className="max-h-64 space-y-2 overflow-y-auto pe-1">{children}</div>
    </fieldset>
  );
}

const optionClass = 'flex min-h-11 items-start gap-3 rounded-lg border p-3';

/** Put one paid order on a planned run: pick the run. A link opens the "new run" form with this order ticked instead. */
export function AddOrderToRunDialog({ order, onClose }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const runs = useRuns({ status: 'planned', limit: 100 });
  const add = useAddRunOrder();
  const [runId, setRunId] = useState('');

  function submit() {
    add.mutate(
      { id: runId, orderId: order.id },
      {
        onSuccess: () => {
          toast.success(t('logistics.runs.orderAdded'));
          onClose();
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  }

  let body;
  if (runs.isPending) body = <Skeleton className="h-24 w-full" />;
  else if (runs.isError) body = <ErrorState error={runs.error} onRetry={runs.refetch} />;
  else if (runs.data.items.length === 0)
    body = <p className="text-sm text-muted-foreground">{t('logistics.runs.noPlanned')}</p>;
  else {
    body = (
      <RadioGroup value={runId} onValueChange={setRunId} aria-label={t('logistics.runs.pickRun')}>
        <PickList legend={t('logistics.runs.pickRun')}>
          {runs.data.items.map((run) => (
            <Label key={run.id} htmlFor={`run-${run.id}`} className={optionClass}>
              <RadioGroupItem id={`run-${run.id}`} value={run.id} className="mt-1" />
              <span className="min-w-0 space-y-1">
                <span className="block font-medium">
                  {formatDate(run.run_date, lang)} · {run.partner_name}
                </span>
                <span className="block text-sm font-normal text-muted-foreground">
                  {pickName({ name_bn: run.district_name_bn, name_en: run.district_name_en }, lang)}{' '}
                  ·{' '}
                  {t('logistics.runs.orderCount', {
                    count: toLocaleDigits(run.shipment_count, lang),
                  })}
                </span>
              </span>
            </Label>
          ))}
        </PickList>
      </RadioGroup>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {t('logistics.runs.addOrderTitle', { number: order.order_number })}
          </DialogTitle>
          <DialogDescription>{t('logistics.runs.addOrderHelp')}</DialogDescription>
        </DialogHeader>
        {body}
        <Button asChild variant="link" className="h-11 justify-start px-0">
          <Link to={`/logistics/runs?create=1&order=${order.id}`}>
            {t('logistics.runs.newRunInstead')}
          </Link>
        </Button>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            className="h-11"
            disabled={!runId}
            pending={add.isPending}
            onClick={submit}
          >
            <Truck className="size-5" aria-hidden="true" />
            {t('logistics.runs.addOrder')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Put a paid order on this planned run: pick the order. The run's district narrows the list to crops leaving from it. */
export function AddRunOrderDialog({ run, onClose }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const orders = useLogisticsOrders({ stage: 'awaiting_assignment', limit: 100 });
  const add = useAddRunOrder();
  const [orderId, setOrderId] = useState('');
  const [error, setError] = useState(null);
  const candidates = runnableOrders(orders.data?.items, run.district_id);

  function submit() {
    setError(null);
    add.mutate(
      { id: run.id, orderId },
      {
        onSuccess: () => {
          toast.success(t('logistics.runs.orderAdded'));
          onClose();
        },
        onError: (err) => setError(errorMessage(err)),
      },
    );
  }

  let body;
  if (orders.isPending) body = <Skeleton className="h-24 w-full" />;
  else if (orders.isError) body = <ErrorState error={orders.error} onRetry={orders.refetch} />;
  else if (candidates.length === 0)
    body = <p className="text-sm text-muted-foreground">{t('logistics.runs.noOrdersToAdd')}</p>;
  else {
    body = (
      <RadioGroup
        value={orderId}
        onValueChange={setOrderId}
        aria-label={t('logistics.runs.pickOrder')}
      >
        <PickList legend={t('logistics.runs.pickOrder')}>
          {candidates.map((order) => (
            <Label key={order.id} htmlFor={`order-${order.id}`} className={optionClass}>
              <RadioGroupItem id={`order-${order.id}`} value={order.id} className="mt-1" />
              <span className="min-w-0 space-y-1">
                <span className="block font-medium">{order.order_number}</span>
                <span className="block text-sm font-normal text-muted-foreground">
                  <CropQuantity row={order} /> · <Place place={order.origin} /> →{' '}
                  <Place place={order.destination} />
                </span>
                {order.delivery_plan && (
                  <span className="block text-sm font-normal text-muted-foreground">
                    <DateTime value={order.delivery_plan.pickup_window_start} />
                  </span>
                )}
              </span>
            </Label>
          ))}
        </PickList>
      </RadioGroup>
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t('logistics.runs.addOrder')}</DialogTitle>
          <DialogDescription>{t('logistics.runs.addToThisHelp')}</DialogDescription>
        </DialogHeader>
        {error && (
          <Alert variant="destructive" role="alert">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        )}
        {body}
        <DialogFooter className="gap-2 sm:gap-2">
          <Button variant="outline" className="h-11" onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            className="h-11"
            disabled={!orderId}
            pending={add.isPending}
            onClick={submit}
          >
            {t('logistics.runs.addOrder')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
