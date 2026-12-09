import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import Money from '@/components/common/Money';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import MoneyDialogShell, { AmountField } from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import TextField from '@/features/auth/components/TextField';
import { useSetDeliveryPlan } from '@/features/logistics/api';
import {
  PLAN_FIELDS,
  PLAN_SERVER_FIELD,
  deliveryPlanSchema,
  emptyPlanForm,
  toPlanBody,
} from '@/features/logistics/schemas';
import { isoToDhakaInput } from '@/lib/format';

/** Form values from an order row: the saved plan, or empty (the farmer's pickup window is shown as a hint, not copied). */
function planDefaults(order) {
  const plan = order.delivery_plan;
  if (!plan) return emptyPlanForm;
  return {
    delivery_charge: String(plan.delivery_charge ?? ''),
    pickup_start: isoToDhakaInput(plan.pickup_window_start),
    pickup_end: isoToDhakaInput(plan.pickup_window_end),
    delivery_start: isoToDhakaInput(plan.delivery_window_start),
    delivery_end: isoToDhakaInput(plan.delivery_window_end),
  };
}

/**
 * Sets the delivery charge and the pickup and delivery windows of one order. The route's base fee is shown as a guide
 * ("use this fee" only copies the server's text into the field); the total payable is the server's and is not computed here.
 * Mount it only while it is open, with the order as the key.
 */
export default function DeliveryPlanDialog({ order, onClose }) {
  const { t } = useTranslation();
  const setPlan = useSetDeliveryPlan();
  const schema = useMemo(() => deliveryPlanSchema(), []);
  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema,
    defaults: planDefaults(order),
    fields: PLAN_FIELDS,
    submit: async (values) => {
      try {
        await setPlan.mutateAsync({ id: order.id, body: toPlanBody(values) });
      } catch (err) {
        // The server names its own fields; the form's inputs are called pickup_start and so on.
        if (err.status === 422 && err.errors?.length > 0) {
          for (const item of err.errors) {
            form.setError(PLAN_SERVER_FIELD[item.field] ?? 'root.server', {
              type: 'server',
              message: item.message,
            });
          }
          return;
        }
        throw err;
      }
      toast.success(t('logistics.plan.saved'));
      onClose();
    },
  });
  const { register, setValue, formState } = form;
  const { errors } = formState;
  const route = order.route;
  const prep = order.pickup_preparation;

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('logistics.plan.title', { number: order.order_number })}
      description={t('logistics.plan.help')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('logistics.plan.save')}
    >
      <Alert>
        <AlertDescription className="space-y-2">
          {route ? (
            <>
              <p>
                {t('logistics.plan.feeGuide')}:{' '}
                <Money value={route.base_fee} className="font-semibold" />
                {!route.is_active && <span> · {t('logistics.plan.routeOff')}</span>}
              </p>
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() =>
                  setValue('delivery_charge', String(route.base_fee), {
                    shouldDirty: true,
                    shouldValidate: true,
                  })
                }
              >
                {t('logistics.plan.useFee')}
              </Button>
            </>
          ) : (
            <p>{t('logistics.plan.noRoute')}</p>
          )}
        </AlertDescription>
      </Alert>
      <AmountField
        id="plan-charge"
        label={t('logistics.plan.charge')}
        hint={t('logistics.plan.chargeHint')}
        error={errors.delivery_charge}
        register={register('delivery_charge')}
      />
      {prep?.pickup_window_start && (
        <p className="text-sm text-muted-foreground">
          {t('logistics.plan.farmerWindow')}: <DateTime value={prep.pickup_window_start} /> –{' '}
          <DateTime value={prep.pickup_window_end} />
        </p>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          id="plan-pickup-start"
          type="datetime-local"
          label={t('logistics.plan.pickupStart')}
          error={errors.pickup_start}
          {...register('pickup_start')}
        />
        <TextField
          id="plan-pickup-end"
          type="datetime-local"
          label={t('logistics.plan.pickupEnd')}
          error={errors.pickup_end}
          {...register('pickup_end')}
        />
        <TextField
          id="plan-delivery-start"
          type="datetime-local"
          label={t('logistics.plan.deliveryStart')}
          error={errors.delivery_start}
          {...register('delivery_start')}
        />
        <TextField
          id="plan-delivery-end"
          type="datetime-local"
          label={t('logistics.plan.deliveryEnd')}
          error={errors.delivery_end}
          {...register('delivery_end')}
        />
      </div>
      <p className="text-sm text-muted-foreground">{t('logistics.plan.windowHint')}</p>
    </MoneyDialogShell>
  );
}
