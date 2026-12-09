import { useMemo, useState } from 'react';
import { Controller } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import DateTime from '@/components/common/DateTime';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { FieldBlock } from '@/features/admin/components/CrudFields';
import DistrictSelect from '@/features/admin/components/DistrictSelect';
import MoneyDialogShell from '@/features/admin/components/money/MoneyDialogShell';
import { useMoneyForm } from '@/features/admin/components/money/useMoneyForm';
import TextField from '@/features/auth/components/TextField';
import { useCreateRun, useLogisticsOrders, usePartners } from '@/features/logistics/api';
import { CropQuantity, Place } from '@/features/logistics/components/LogisticsParts';
import { runnableOrders } from '@/features/logistics/logisticsRules';
import {
  MAX_ORDERS_PER_RUN,
  RUN_FIELDS,
  VEHICLE_REG_MAX,
  emptyRunForm,
  runDatePassed,
  runSchema,
  toRunBody,
} from '@/features/logistics/schemas';
import { dhakaToday } from '@/lib/format';

/**
 * Creates a run: a partner, a date, the pickup district and one or more paid orders that wait for a run (1 to 50). All of
 * the orders are put on the run or none is. `presetOrderId` ticks one order (the "new run" link of an order card).
 * Mount it only while it is open.
 */
export default function CreateRunDialog({ presetOrderId, onClose, onCreated }) {
  const { t } = useTranslation();
  const partners = usePartners({ is_active: true, limit: 100 });
  const orders = useLogisticsOrders({ stage: 'awaiting_assignment', limit: 100 });
  const create = useCreateRun();
  const [picked, setPicked] = useState(presetOrderId ? [presetOrderId] : []);
  const [pickError, setPickError] = useState(null);
  const schema = useMemo(() => runSchema, []);
  const today = dhakaToday();

  const { form, onSubmit, serverError, pending } = useMoneyForm({
    open: true,
    schema,
    defaults: emptyRunForm,
    fields: RUN_FIELDS,
    submit: async (values) => {
      if (runDatePassed(values.run_date)) {
        form.setError('run_date', { type: 'validate', message: 'logistics.runs.errors.datePast' });
        return;
      }
      const ids = picked.filter((id) =>
        runnableOrders(orders.data?.items, values.district_id).some((o) => o.id === id),
      );
      if (ids.length === 0) {
        setPickError('logistics.runs.errors.noOrders');
        return;
      }
      const run = await create.mutateAsync(toRunBody(values, ids));
      toast.success(t('logistics.runs.created'));
      // The page that opened the dialog may leave for the new run; it only closes the dialog when it stays.
      if (onCreated) onCreated(run);
      else onClose();
    },
  });
  const { register, control, watch, formState } = form;
  const { errors } = formState;
  const districtId = watch('district_id');
  const candidates = runnableOrders(orders.data?.items, districtId);
  // Orders ticked earlier stay ticked only while they are still on offer.
  const visiblePicked = picked.filter((id) => candidates.some((o) => o.id === id));

  function toggle(id, on) {
    setPickError(null);
    setPicked((list) => (on ? [...list, id] : list.filter((x) => x !== id)));
  }

  return (
    <MoneyDialogShell
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('logistics.runs.createTitle')}
      description={t('logistics.runs.createHelp')}
      onSubmit={onSubmit}
      error={serverError}
      pending={pending}
      confirmText={t('logistics.runs.create')}
    >
      <FieldBlock id="run-partner" label={t('logistics.runs.partner')} error={errors.partner_id}>
        <Controller
          control={control}
          name="partner_id"
          render={({ field }) => (
            <Select
              value={field.value}
              onValueChange={field.onChange}
              disabled={partners.isPending}
            >
              <SelectTrigger id="run-partner" className="h-11 w-full">
                <SelectValue placeholder={t('logistics.runs.pickPartner')} />
              </SelectTrigger>
              <SelectContent>
                {(partners.data?.items ?? []).map((partner) => (
                  <SelectItem key={partner.id} value={partner.id}>
                    {partner.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        />
      </FieldBlock>
      <TextField
        id="run-date"
        type="date"
        min={today}
        label={t('logistics.runs.date')}
        error={errors.run_date}
        {...register('run_date')}
      />
      <FieldBlock
        id="run-district"
        label={t('logistics.runs.district')}
        hint={t('logistics.runs.districtHint')}
        error={errors.district_id}
      >
        <Controller
          control={control}
          name="district_id"
          render={({ field }) => (
            <DistrictSelect id="run-district" value={field.value} onChange={field.onChange} />
          )}
        />
      </FieldBlock>
      <TextField
        id="run-vehicle"
        label={t('logistics.runs.vehicleReg')}
        hint={t('logistics.runs.vehicleHint')}
        maxLength={VEHICLE_REG_MAX}
        error={errors.vehicle_reg}
        {...register('vehicle_reg')}
      />

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">
          {t('logistics.runs.pickOrders')} ({visiblePicked.length}/{MAX_ORDERS_PER_RUN})
        </legend>
        {orders.isPending ? (
          <Skeleton className="h-20 w-full" />
        ) : candidates.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('logistics.runs.noOrdersToAdd')}</p>
        ) : (
          <ul className="max-h-60 space-y-2 overflow-y-auto pe-1">
            {candidates.map((order) => (
              <li key={order.id}>
                <Label
                  htmlFor={`run-order-${order.id}`}
                  className="flex min-h-11 items-start gap-3 rounded-lg border p-3"
                >
                  <Checkbox
                    id={`run-order-${order.id}`}
                    className="mt-1"
                    checked={picked.includes(order.id)}
                    disabled={!picked.includes(order.id) && picked.length >= MAX_ORDERS_PER_RUN}
                    onCheckedChange={(on) => toggle(order.id, on === true)}
                  />
                  <span className="min-w-0 space-y-1">
                    <span className="block font-medium">{order.order_number}</span>
                    <span className="block text-sm font-normal text-muted-foreground">
                      <CropQuantity row={order} /> · <Place place={order.origin} /> →{' '}
                      <Place place={order.destination} />
                    </span>
                    {order.delivery_plan && (
                      <span className="block text-sm font-normal text-muted-foreground">
                        {t('logistics.orders.pickupWindow')}:{' '}
                        <DateTime value={order.delivery_plan.pickup_window_start} />
                      </span>
                    )}
                  </span>
                </Label>
              </li>
            ))}
          </ul>
        )}
        {pickError && <p className="text-sm text-destructive-text">{t(pickError)}</p>}
      </fieldset>
    </MoneyDialogShell>
  );
}
