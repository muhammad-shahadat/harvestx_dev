import { useMemo, useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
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
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useOrderPolicies, useProposeChanges } from '@/features/orders/api';
import PolicyVersions from '@/features/orders/components/PolicyVersions';
import { policyVersionsBody } from '@/features/orders/orderPolicies';
import {
  PROPOSE_FORM_FIELDS,
  emptyProposeForm,
  proposeChangesSchema,
  toProposeBody,
} from '@/features/orders/schemas';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors } from '@/lib/errors';
import { dhakaToday, formatDate, pickName } from '@/lib/format';

/** Server codes that belong on one field of the form, or on the form itself (field 'form'). */
const SERVER_ERRORS = {
  QUANTITY_ABOVE_STOCK: { field: 'quantity', key: 'orders.errors.aboveStock' },
  DELIVERY_DATE_TOO_EARLY: { field: 'delivery_date', key: 'orders.errors.dateTooEarly' },
  NO_CHANGES: { field: 'form', key: 'orders.propose.errors.same' },
};

/**
 * The farmer proposes other terms for a requested order: a quantity, a price or a delivery date (at least one), after
 * reading the three policies and ticking "I have read these" (the same versions as accepting). The unit stays the
 * listing's. Nothing is reserved until the buyer confirms. `order` gives the current terms, `unit` the unit object.
 */
export default function ProposeChangesDialog({ order, unit, open, onOpenChange }) {
  const { t } = useTranslation();
  const lang = useLang();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const policies = useOrderPolicies(order.id, open);
  const propose = useProposeChanges();
  const [formError, setFormError] = useState(null);
  const today = dhakaToday();
  const schema = useMemo(() => proposeChangesSchema(order, today), [order, today]);
  const body = policyVersionsBody(policies.data);
  const unitName = typeof unit === 'string' ? unit : pickName(unit, lang);

  const {
    register,
    control,
    handleSubmit,
    reset,
    setError,
    setValue,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: emptyProposeForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  function close(next) {
    if (!next) {
      reset(emptyProposeForm);
      setFormError(null);
    }
    onOpenChange(next);
  }

  function fail(err) {
    setFormError(null);
    const known = SERVER_ERRORS[err.code];
    if (err.code === 'POLICY_VERSION_MISMATCH') {
      // The texts changed under the farmer: read them again and tick again.
      setValue('policiesRead', false);
      policies.refetch();
      setFormError(errorMessage(err));
    } else if (known?.field === 'form') {
      setFormError(t(known.key));
    } else if (known) {
      setError(known.field, { type: 'server', message: known.key });
    } else if (err.status === 422 && applyFieldErrors(err, setError, PROPOSE_FORM_FIELDS)) {
      // The server's field errors are on the fields now; anything else went to `root.server`.
    } else if (err.status === 409) {
      // The order is no longer waiting for an answer: the page has refetched it; say what happened and close.
      toast.error(errorMessage(err));
      close(false);
    } else {
      setFormError(errorMessage(err));
    }
  }

  const onSubmit = (values) => {
    if (!body) return;
    setFormError(null);
    propose.mutate(
      { id: order.id, body: toProposeBody(values, body) },
      {
        onSuccess: () => {
          toast.success(t('orders.propose.done'));
          close(false);
        },
        onError: fail,
      },
    );
  };

  const alert = formError ?? errors.form?.message ?? errors.root?.server?.message;

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('orders.propose.title')}</DialogTitle>
          <DialogDescription>{t('orders.propose.description')}</DialogDescription>
        </DialogHeader>
        <form id="propose-changes-form" noValidate onSubmit={handleSubmit(onSubmit)}>
          <div className="space-y-4">
            <TextField
              id="propose-quantity"
              label={t('orders.propose.quantity', { unit: unitName })}
              hint={
                <>
                  {t('orders.propose.current')} <Quantity value={order.quantity} unit={unit} />
                </>
              }
              inputMode="decimal"
              autoComplete="off"
              error={errors.quantity}
              {...register('quantity')}
            />
            <TextField
              id="propose-price"
              label={t('orders.propose.price', { unit: unitName })}
              hint={
                <>
                  {t('orders.propose.current')}{' '}
                  <PricePerUnit value={order.unit_price} unit={unit} />
                </>
              }
              inputMode="decimal"
              autoComplete="off"
              error={errors.unit_price}
              {...register('unit_price')}
            />
            <TextField
              id="propose-date"
              type="date"
              min={today}
              label={t('orders.propose.date')}
              hint={
                <>
                  {t('orders.propose.current')} {formatDate(order.requested_delivery_date, lang)}
                </>
              }
              error={errors.delivery_date}
              {...register('delivery_date')}
            />
            <p className="text-sm text-muted-foreground">{t('orders.propose.atLeastOne')}</p>

            {policies.isPending && <Skeleton className="h-32 w-full" />}
            {policies.isError && <ErrorState error={policies.error} onRetry={policies.refetch} />}
            {policies.data && (
              <>
                <PolicyVersions policies={policies.data} />
                {!body && (
                  <Alert variant="destructive">
                    <AlertDescription>{t('orders.accept.missing')}</AlertDescription>
                  </Alert>
                )}
                <div className="space-y-1">
                  <div className="flex items-start gap-3">
                    <Controller
                      control={control}
                      name="policiesRead"
                      render={({ field }) => (
                        <Checkbox
                          id="propose-read"
                          checked={field.value}
                          onCheckedChange={(value) => field.onChange(value === true)}
                          disabled={!body}
                          aria-invalid={errors.policiesRead ? true : undefined}
                          className="mt-1 size-5"
                        />
                      )}
                    />
                    <Label htmlFor="propose-read" className="min-h-11 leading-snug">
                      {t('orders.accept.read')}
                    </Label>
                  </div>
                  {errors.policiesRead && (
                    <p className="text-sm text-destructive-text">
                      {errorText(errors.policiesRead)}
                    </p>
                  )}
                </div>
              </>
            )}

            {alert && (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
              </Alert>
            )}
          </div>
        </form>
        <DialogFooter className="gap-2 sm:gap-2">
          <Button type="button" variant="outline" className="h-11" onClick={() => close(false)}>
            {t('common.cancel')}
          </Button>
          <LoadingButton
            type="submit"
            form="propose-changes-form"
            className="h-11"
            pending={propose.isPending}
            disabled={!body}
          >
            {t('orders.propose.confirm')}
          </LoadingButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
