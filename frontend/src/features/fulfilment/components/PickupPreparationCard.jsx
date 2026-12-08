import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { PackageCheck } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ConfirmDialog from '@/components/common/ConfirmDialog';
import DateTime from '@/components/common/DateTime';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import Field from '@/features/listings/components/FormField';
import {
  useMarkReadyForPickup,
  usePickupPreparation,
  useSavePickupPreparation,
} from '@/features/fulfilment/api';
import { readyBlockedReason } from '@/features/fulfilment/pickupRules';
import {
  PACKAGING_MAX,
  PICKUP_LOCATION_MAX,
  SERVER_FIELD,
  pickupPreparationSchema,
  toPickupBody,
  toPickupForm,
} from '@/features/fulfilment/schemas';
import { useAuthStore } from '@/stores/authStore';

/**
 * The farmer's pickup card on the order page: where and when the goods can be collected, how they are packed, and how
 * many packages. Saving can be repeated; "Ready for pickup" tells the buyer and operations staff, and only works for a
 * paid order whose details are saved (`readyBlockedReason` says why not; the server decides in the end). The farmer
 * gives a place and a time, never a phone number: nothing here shows or asks for one.
 */
export default function PickupPreparationCard({ order }) {
  const { t } = useTranslation();
  const errorMessage = useErrorMessage();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const preparation = usePickupPreparation(order.id);
  const save = useSavePickupPreparation();
  const ready = useMarkReadyForPickup();
  const [confirming, setConfirming] = useState(false);
  const [formError, setFormError] = useState(null);
  const schema = useMemo(() => pickupPreparationSchema(), []);
  const saved = preparation.data ?? null;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm({
    resolver: zodResolver(schema),
    // The saved details fill the form; a refetch never wipes what the farmer is typing.
    values: toPickupForm(saved),
    resetOptions: { keepDirtyValues: true },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  if (preparation.isPending) return <Skeleton className="h-64 w-full" />;
  if (preparation.isError) {
    return <ErrorState error={preparation.error} onRetry={preparation.refetch} />;
  }

  const blocked = readyBlockedReason({ order, preparation: saved, dirty: isDirty });
  const isReady = blocked === 'alreadyReady';

  function onSubmit(values) {
    setFormError(null);
    save.mutate(
      { id: order.id, body: toPickupBody(values) },
      {
        onSuccess: () => toast.success(t('fulfilment.pickup.saved')),
        onError: (err) => {
          if (err.status === 422 && err.errors.length > 0) {
            // The server names its own fields; the form's window inputs are called window_start and window_end.
            for (const item of err.errors) {
              setError(SERVER_FIELD[item.field] ?? 'root.server', { type: 'server', message: item.message });
            }
            return;
          }
          setFormError(errorMessage(err));
        },
      },
    );
  }

  function markReady() {
    ready.mutate(order.id, {
      onSuccess: () => toast.success(t('fulfilment.ready.done')),
      onError: (err) => toast.error(errorMessage(err)),
      onSettled: () => setConfirming(false),
    });
  }

  const alert = formError ?? errors.root?.server?.message;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-lg">{t('fulfilment.pickup.title')}</CardTitle>
        <p className="text-sm text-muted-foreground">{t('fulfilment.pickup.help')}</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {isReady && (
          <Alert>
            <PackageCheck aria-hidden="true" />
            <AlertDescription>
              {t('fulfilment.ready.isReady')}
              {saved?.ready_at && (
                <>
                  {' '}
                  <DateTime value={saved.ready_at} />
                </>
              )}
            </AlertDescription>
          </Alert>
        )}

        <form id="pickup-preparation-form" noValidate className="space-y-4" onSubmit={handleSubmit(onSubmit)}>
          <TextField
            id="pickup-location"
            label={t('fulfilment.pickup.location')}
            hint={t('fulfilment.pickup.locationHint')}
            maxLength={PICKUP_LOCATION_MAX}
            autoComplete="off"
            error={errors.pickup_location}
            {...register('pickup_location')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <TextField
              id="pickup-start"
              type="datetime-local"
              label={t('fulfilment.pickup.windowStart')}
              error={errors.window_start}
              {...register('window_start')}
            />
            <TextField
              id="pickup-end"
              type="datetime-local"
              label={t('fulfilment.pickup.windowEnd')}
              error={errors.window_end}
              {...register('window_end')}
            />
          </div>
          <p className="-mt-2 text-sm text-muted-foreground">{t('fulfilment.pickup.windowHint')}</p>
          <Field
            id="pickup-packaging"
            label={t('fulfilment.pickup.packaging')}
            error={errors.packaging_details}
            hint={t('fulfilment.pickup.packagingHint')}
          >
            <Textarea
              id="pickup-packaging"
              rows={3}
              maxLength={PACKAGING_MAX}
              aria-invalid={errors.packaging_details ? true : undefined}
              {...register('packaging_details')}
            />
          </Field>
          <TextField
            id="pickup-count"
            label={t('fulfilment.pickup.count')}
            inputMode="numeric"
            autoComplete="off"
            error={errors.package_count}
            {...register('package_count')}
          />

          {alert && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
            </Alert>
          )}

          <LoadingButton type="submit" className="h-11" pending={save.isPending} disabled={suspended}>
            {t('fulfilment.pickup.save')}
          </LoadingButton>
        </form>

        {!isReady && (
          <div className="space-y-2 border-t pt-4">
            <p className="text-sm text-muted-foreground">
              {blocked ? t(`fulfilment.ready.blocked.${blocked}`) : t('fulfilment.ready.help')}
            </p>
            <LoadingButton
              type="button"
              variant="outline"
              className="h-11"
              pending={ready.isPending}
              disabled={Boolean(blocked) || suspended}
              onClick={() => setConfirming(true)}
            >
              <PackageCheck className="size-4" aria-hidden="true" />
              {t('fulfilment.ready.label')}
            </LoadingButton>
          </div>
        )}
      </CardContent>

      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('fulfilment.ready.title')}
        description={t('fulfilment.ready.description')}
        confirmText={t('fulfilment.ready.confirm')}
        pending={ready.isPending}
        onConfirm={markReady}
      />
    </Card>
  );
}
