import { useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  CircleCheck,
  ClipboardCheck,
  PackageCheck,
  PackageX,
  Scale,
  ShieldCheck,
  Truck,
  TriangleAlert,
  UserX,
} from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import Quantity from '@/components/common/Quantity';
import StatusBadge from '@/components/common/StatusBadge';
import Timeline from '@/components/common/Timeline';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useShipment, useUpdateShipmentStatus } from '@/features/logistics/api';
import FailedAttemptDialog from '@/features/logistics/components/FailedAttemptDialog';
import { CropQuantity, FileLinks, Place } from '@/features/logistics/components/LogisticsParts';
import PickupRecordDialog from '@/features/logistics/components/PickupRecordDialog';
import ReceiptProofDialog from '@/features/logistics/components/ReceiptProofDialog';
import ResolveExceptionDialog from '@/features/logistics/components/ResolveExceptionDialog';
import { isFieldWork, shipmentActions } from '@/features/logistics/logisticsRules';
import { DELIVERED_BODY, IN_TRANSIT_BODY } from '@/features/logistics/schemas';
import { useLang } from '@/hooks/useLang';
import { formatDate, toLocaleDigits } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

const bigButton = 'h-14 w-full justify-start gap-3 text-base';

/**
 * /logistics/shipments/:id: made for a phone in the field. The next steps are big buttons: record pickup (actual quantity,
 * grade, photos or the farmer's acknowledgement), pickup failed, in transit, delivery failed, proof of receipt and
 * delivered. Delivered stays off until a proof is saved. Resolving an exception shows only to administrators.
 */
export default function LogisticsShipmentDetailPage() {
  const { id } = useParams();
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const role = useAuthStore((s) => s.user?.role);
  const shipment = useShipment(id);
  const status = useUpdateShipmentStatus();
  const unit = useUnitFor();
  const [dialog, setDialog] = useState(null); // 'pickup' | 'failed' | 'proof' | 'resolve' | 'delivered'

  if (shipment.isPending) return <PageSkeleton />;
  if (shipment.isError) {
    return shipment.error.status === 404 ? (
      <NotFoundState />
    ) : (
      <ErrorState error={shipment.error} onRetry={shipment.refetch} />
    );
  }

  const data = shipment.data;
  const actions = shipmentActions(data, role);
  const hasAnyAction = [
    actions.pickup,
    actions.failedPickup,
    actions.inTransit,
    actions.failedDelivery,
    actions.proof,
    actions.delivered,
    actions.resolve,
  ].some(Boolean);
  const blockedBeforePickup = data.status === 'scheduled' && !isFieldWork(data);
  const close = () => setDialog(null);
  const update = (body, onDone) =>
    status.mutate(
      { id, body },
      {
        onSuccess: () => {
          toast.success(t(`logistics.shipment.updated.${body.status}`));
          onDone?.();
        },
        onError: (err) => {
          onDone?.();
          toast.error(errorMessage(err));
        },
      },
    );

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.order_number}
        backTo="/logistics/shipments"
        badge={<StatusBadge kind="shipment" value={data.status} />}
        actions={<CropQuantity row={data} className="text-base" />}
      />

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('logistics.shipment.nextTitle')}</CardTitle>
          <p className="text-sm text-muted-foreground">
            {t(`logistics.shipment.next.${data.status}`)}
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          {blockedBeforePickup && (
            <Alert>
              <TriangleAlert aria-hidden="true" />
              <AlertDescription>
                {data.order_status !== 'confirmed'
                  ? t('logistics.shipment.orderNotActive')
                  : t('logistics.shipment.runNotDispatched')}
                {data.run_id && (
                  <>
                    {' '}
                    <Link className="text-primary underline" to={`/logistics/runs/${data.run_id}`}>
                      {t('logistics.shipment.openRun')}
                    </Link>
                  </>
                )}
              </AlertDescription>
            </Alert>
          )}
          {actions.pickup && (
            <Button className={bigButton} onClick={() => setDialog('pickup')}>
              <PackageCheck className="size-6" aria-hidden="true" />
              {t('logistics.shipment.actions.pickup')}
            </Button>
          )}
          {actions.failedPickup && (
            <Button variant="outline" className={bigButton} onClick={() => setDialog('failed')}>
              <PackageX className="size-6" aria-hidden="true" />
              {t('logistics.shipment.actions.failedPickup')}
            </Button>
          )}
          {actions.inTransit && (
            <LoadingButton
              className={bigButton}
              pending={status.isPending && status.variables?.body?.status === 'in_transit'}
              disabled={status.isPending}
              onClick={() => update(IN_TRANSIT_BODY)}
            >
              {!(status.isPending && status.variables?.body?.status === 'in_transit') && (
                <Truck className="size-6" aria-hidden="true" />
              )}
              {t('logistics.shipment.actions.inTransit')}
            </LoadingButton>
          )}
          {actions.failedDelivery && (
            <Button variant="outline" className={bigButton} onClick={() => setDialog('failed')}>
              <UserX className="size-6" aria-hidden="true" />
              {t('logistics.shipment.actions.failedDelivery')}
            </Button>
          )}
          {actions.proof && (
            <Button variant="outline" className={bigButton} onClick={() => setDialog('proof')}>
              <ClipboardCheck className="size-6" aria-hidden="true" />
              {t('logistics.shipment.actions.proof')}
            </Button>
          )}
          {actions.delivered && (
            <div className="space-y-1">
              <Button
                className={bigButton}
                disabled={!actions.deliveredEnabled}
                onClick={() => setDialog('delivered')}
              >
                <CircleCheck className="size-6" aria-hidden="true" />
                {t('logistics.shipment.actions.delivered')}
              </Button>
              {!actions.deliveredEnabled && (
                <p className="text-sm text-muted-foreground">{t('logistics.shipment.needProof')}</p>
              )}
            </div>
          )}
          {actions.resolve && (
            <Button
              variant="destructive"
              className={bigButton}
              onClick={() => setDialog('resolve')}
            >
              <ShieldCheck className="size-6" aria-hidden="true" />
              {t('logistics.shipment.actions.resolve')}
            </Button>
          )}
          {data.status === 'delivery_exception' && !actions.resolve && (
            <Alert>
              <Scale aria-hidden="true" />
              <AlertDescription>{t('logistics.shipment.adminDecides')}</AlertDescription>
            </Alert>
          )}
          {!hasAnyAction && !blockedBeforePickup && data.status !== 'delivery_exception' && (
            <p className="text-sm text-muted-foreground">{t('logistics.shipment.noSteps')}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('logistics.shipment.details')}</CardTitle>
        </CardHeader>
        <CardContent>
          <KeyValueList
            items={[
              { label: t('logistics.shipments.order'), value: data.order_number },
              { label: t('logistics.shipments.partner'), value: data.partner_name },
              {
                label: t('logistics.shipment.run'),
                value: data.run_id ? (
                  <Link className="text-primary underline" to={`/logistics/runs/${data.run_id}`}>
                    {formatDate(data.run_date, lang)}
                  </Link>
                ) : null,
              },
              { label: t('logistics.orders.to'), value: <Place place={data.destination} /> },
              {
                label: t('logistics.shipments.attempts'),
                value: toLocaleDigits(data.failed_attempts, lang),
              },
              {
                label: t('logistics.shipment.scheduledAt'),
                value: data.scheduled_at ? <DateTime value={data.scheduled_at} /> : null,
              },
              {
                label: t('logistics.shipment.deliveredAt'),
                value: data.delivered_at ? <DateTime value={data.delivered_at} /> : null,
              },
              {
                label: t('logistics.shipment.buyerCode'),
                value: t(data.has_confirmation_code ? 'common.yes' : 'common.no'),
              },
              {
                label: t('logistics.shipment.orderStatus'),
                value: <StatusBadge kind="order" value={data.order_status} />,
              },
            ]}
          />
        </CardContent>
      </Card>

      {data.pickup_record && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('logistics.shipment.pickupRecord')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <KeyValueList
              items={[
                {
                  label: t('logistics.pickup.quantity'),
                  value: <Quantity value={data.pickup_record.actual_quantity} unit={unit(data)} />,
                },
                {
                  label: t('logistics.pickup.packages'),
                  value: toLocaleDigits(data.pickup_record.package_count, lang),
                },
                { label: t('logistics.pickup.grade'), value: data.pickup_record.operator_grade },
                {
                  label: t('logistics.pickup.ack'),
                  value: t(data.pickup_record.farmer_acknowledged ? 'common.yes' : 'common.no'),
                },
                {
                  label: t('logistics.shipment.pickedUpAt'),
                  value: <DateTime value={data.pickup_record.picked_up_at} />,
                },
              ]}
            />
            <FileLinks items={data.pickup_record.evidence} label={t('logistics.shipment.photos')} />
          </CardContent>
        </Card>
      )}

      {data.delivery_attempts.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('logistics.shipment.attempts')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {data.delivery_attempts.map((attempt) => (
                <li key={attempt.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="font-medium">
                    {t(`logistics.attempt.kind.${attempt.kind}`)} ·{' '}
                    <DateTime value={attempt.attempted_at} />
                  </p>
                  <p className="text-sm">{attempt.reason}</p>
                  {attempt.rescheduled_to && (
                    <p className="text-sm text-muted-foreground">
                      {t('logistics.attempt.next')}: <DateTime value={attempt.rescheduled_to} />
                    </p>
                  )}
                  <FileLinks items={[attempt]} label={t('logistics.shipment.photos')} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {data.receipt_proofs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">{t('logistics.shipment.proofs')}</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="divide-y">
              {data.receipt_proofs.map((proof) => (
                <li key={proof.id} className="space-y-2 py-3 first:pt-0 last:pb-0">
                  <p className="font-medium">
                    {t(`logistics.proof.methods.${proof.method}`, { defaultValue: proof.method })} ·{' '}
                    <DateTime value={proof.recorded_at} />
                  </p>
                  <FileLinks items={[proof]} label={t('logistics.shipment.photos')} />
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('logistics.shipment.history')}</CardTitle>
        </CardHeader>
        <CardContent>
          <Timeline
            items={[...data.events].reverse().map((event) => ({
              id: event.id,
              title: t(`status.shipment.${event.status}`, { defaultValue: event.status }),
              description: [event.reason, event.notes].filter(Boolean).join(' · ') || undefined,
              at: event.occurred_at,
            }))}
          />
        </CardContent>
      </Card>

      {dialog === 'pickup' && <PickupRecordDialog shipment={data} onClose={close} />}
      {dialog === 'failed' && <FailedAttemptDialog shipment={data} onClose={close} />}
      {dialog === 'proof' && <ReceiptProofDialog shipment={data} onClose={close} />}
      {dialog === 'resolve' && <ResolveExceptionDialog shipment={data} onClose={close} />}
      {dialog === 'delivered' && (
        <ConfirmDialog
          open
          onOpenChange={(open) => !open && close()}
          title={t('logistics.shipment.deliveredTitle', { number: data.order_number })}
          description={t('logistics.shipment.deliveredText')}
          confirmText={t('logistics.shipment.actions.delivered')}
          pending={status.isPending}
          onConfirm={() => update(DELIVERED_BODY, close)}
        />
      )}
    </div>
  );
}
