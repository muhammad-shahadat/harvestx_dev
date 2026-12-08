import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import LoadingButton from '@/components/common/LoadingButton';
import { Button } from '@/components/ui/button';
import UnitSelect from '@/components/common/UnitSelect';
import { Textarea } from '@/components/ui/textarea';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useCreateOffer, useEditOffer } from '@/features/demand/api';
import ListingSelect from '@/features/demand/components/ListingSelect';
import { OFFER_FIELDS, emptyOffer, offerSchema, toOfferBody, toOfferEditBody } from '@/features/demand/schemas';
import Field from '@/features/listings/components/FormField';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { dhakaToday } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

/**
 * The farmer's offer form. Without `offer` it makes a new offer on `request` (POST); with `offer` it edits it (PATCH).
 * `request` needs `id`, `crop_id`, `quantity` and `unit_id` (the new offer starts from the request's own quantity and unit).
 */
export default function OfferForm({ request, offer, onDone, onCancel }) {
  const { t } = useTranslation();
  const create = useCreateOffer(request.id);
  const edit = useEditOffer();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [formError, setFormError] = useState(null);
  const today = dhakaToday();
  const schema = useMemo(() => offerSchema(today), [today]);
  const pending = create.isPending || edit.isPending;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: offer
      ? {
          price_per_unit: offer.price_per_unit,
          quantity: offer.quantity,
          unit_id: String(offer.unit_id),
          available_on: offer.available_on,
          listing_id: offer.listing_id ?? '',
          note: offer.note ?? '',
        }
      : { ...emptyOffer, quantity: request.quantity ?? '', unit_id: request.unit_id ? String(request.unit_id) : '' },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const noteValue = useWatch({ control, name: 'note' });

  function fail(err) {
    setFormError(null);
    if (err.code === 'VALIDATION_FAILED' && applyFieldErrors(err, setError, OFFER_FIELDS)) return;
    if (err.errors?.length > 0 && applyFieldErrors(err, setError, OFFER_FIELDS)) return;
    // 409: one live offer per request, request closed, offer locked. The record is read again; the message says which.
    setFormError(getErrorMessage(err, t));
    if (err.code === 'OFFER_ALREADY_EXISTS') onDone?.(null);
  }

  function succeed(saved, message) {
    toast.success(message);
    onDone?.(saved);
  }

  const onSubmit = (values) => {
    setFormError(null);
    if (offer) {
      edit.mutate(
        { id: offer.id, body: toOfferEditBody(values) },
        { onSuccess: (saved) => succeed(saved, t('demand.offer.updated')), onError: fail },
      );
    } else {
      create.mutate(toOfferBody(values), { onSuccess: (saved) => succeed(saved, t('demand.offer.sent')), onError: fail });
    }
  };

  const unitId = 'offer-unit';
  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-4">
      {(formError || errors.root?.server) && <FormAlert>{formError ?? errors.root.server.message}</FormAlert>}
      <TextField
        id="offer-price"
        label={t('demand.offer.price')}
        hint={t('demand.offer.priceHint')}
        inputMode="decimal"
        autoComplete="off"
        error={errors.price_per_unit}
        {...register('price_per_unit')}
      />
      <TextField
        id="offer-quantity"
        label={t('demand.offer.quantity')}
        hint={t('demand.offer.quantityHint')}
        inputMode="decimal"
        autoComplete="off"
        error={errors.quantity}
        {...register('quantity')}
      />
      <Field id={unitId} label={t('demand.offer.unit')} error={errors.unit_id}>
        <Controller
          name="unit_id"
          control={control}
          render={({ field }) => <UnitSelect id={unitId} value={field.value} onChange={field.onChange} />}
        />
      </Field>
      <TextField
        id="offer-date"
        type="date"
        min={today}
        label={t('demand.offer.availableOn')}
        hint={t('demand.offer.availableOnHint')}
        error={errors.available_on}
        {...register('available_on')}
      />
      <Field id="offer-listing" label={t('demand.offer.listing')} error={errors.listing_id} hint={t('demand.offer.listingHint')}>
        <Controller
          name="listing_id"
          control={control}
          render={({ field }) => (
            <ListingSelect id="offer-listing" value={field.value} onChange={field.onChange} cropId={request.crop_id} />
          )}
        />
      </Field>
      <Field id="offer-note" label={t('demand.offer.note')} error={errors.note} hint={t('demand.maskingNote')}>
        <Textarea id="offer-note" rows={3} aria-invalid={errors.note ? true : undefined} {...register('note')} />
        <p className="text-end text-xs text-muted-foreground">{noteValue?.length ?? 0} / 1000</p>
      </Field>
      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" className="h-11" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
        <LoadingButton type="submit" className="h-11" pending={pending} disabled={suspended}>
          {offer ? t('common.save') : t('demand.offer.submit')}
        </LoadingButton>
      </div>
    </form>
  );
}
