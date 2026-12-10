import { useMemo, useState } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import { Info } from 'lucide-react';
import { toast } from 'sonner';
import { useTranslation } from 'react-i18next';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import PricePerUnit from '@/components/common/PricePerUnit';
import Quantity from '@/components/common/Quantity';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { addressLabel } from '@/features/account/addressLabel';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useDeliveryCheck } from '@/features/browse/api';
import { DeliveryCheck } from '@/features/browse/components/BuyerPanel';
import Field from '@/features/listings/components/FormField';
import { useCreateOrder } from '@/features/orders/api';
import { ORDER_FIELD_ERRORS } from '@/features/orders/orderTerms';
import {
  ORDER_FORM_FIELDS,
  createOrderSchema,
  earliestDeliveryDate,
  emptyOrderForm,
  isPriceText,
  isQuantityText,
  toOrderBody,
} from '@/features/orders/schemas';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { dhakaToday, formatDate, pickName } from '@/lib/format';
import { useAuthStore } from '@/stores/authStore';

function unitName(unit, lang) {
  return typeof unit === 'string' ? unit : pickName(unit, lang);
}

/**
 * The buyer's order form. `terms` are the listing's terms (see `termsFrom`); `source` is `{ listingId, conversationId,
 * offerId }`; `addresses` are the buyer's delivery addresses. The summary has no total: the server works out every
 * amount, so the screen says so and shows the numbers only after the order exists.
 */
export default function OrderForm({ terms, source, addresses, onPoliciesClosed }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const createOrder = useCreateOrder();
  const suspended = useAuthStore((s) => s.user?.account_status === 'suspended');
  const [formError, setFormError] = useState(null);
  const today = dhakaToday();
  const schema = useMemo(() => createOrderSchema(terms, today), [terms, today]);
  const defaultAddress = addresses.find((a) => a.is_default) ?? addresses[0];

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(schema),
    defaultValues: {
      ...emptyOrderForm,
      quantity: terms.quantity ?? '',
      proposed_price: terms.proposed_price ?? terms.asking_price ?? '',
      address_id: defaultAddress ? String(defaultAddress.id) : '',
    },
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const values = useWatch({ control });
  const check = useDeliveryCheck(terms.listing_id, values.address_id, true);
  const notDelivered = check.data?.supported === false;
  const unit = unitName(terms.unit, lang);
  const priceRequired = terms.asking_price === null;
  const chosenAddress = addresses.find((a) => String(a.id) === String(values.address_id));

  function fail(err) {
    setFormError(null);
    if (err.code === 'POLICIES_NOT_PUBLISHED') {
      onPoliciesClosed();
    } else if (err.code === 'ROUTE_NOT_SUPPORTED') {
      setFormError(t('orders.routeNotSupported'));
      queryClient.invalidateQueries({
        queryKey: ['browse', 'listing', terms.listing_id, 'deliveryCheck'],
      });
    } else if (ORDER_FIELD_ERRORS[err.code]) {
      const { field, key } = ORDER_FIELD_ERRORS[err.code];
      setError(field, { type: 'server', message: key });
    } else if (
      err.code === 'VALIDATION_FAILED' &&
      applyFieldErrors(err, setError, ORDER_FORM_FIELDS)
    ) {
      // The field errors are on the fields now; anything unknown went to `root.server`.
    } else {
      setFormError(getErrorMessage(err, t));
      // A state conflict (stock, listing closed): read the record again so the terms on screen are current.
      if (err.status === 409) {
        queryClient.invalidateQueries({ queryKey: ['browse', 'listing'] });
        queryClient.invalidateQueries({ queryKey: ['chats', 'order-draft'] });
        queryClient.invalidateQueries({ queryKey: ['orders', 'offerDraft'] });
      }
    }
  }

  const onSubmit = (data) => {
    setFormError(null);
    createOrder.mutate(toOrderBody(data, { ...source, listingId: terms.listing_id }), {
      onSuccess: (order) => {
        toast.success(t('orders.created', { number: order.order_number }));
        navigate(`/orders/${order.id}`);
      },
      onError: fail,
    });
  };

  return (
    <form noValidate onSubmit={handleSubmit(onSubmit)} className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">
            {pickName({ name_bn: terms.crop_name_bn, name_en: terms.crop_name_en }, lang)}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <KeyValueList
            items={[
              {
                label: t('orders.form.askingPrice'),
                value:
                  terms.asking_price === null ? (
                    t('browse.priceOnRequest')
                  ) : (
                    <PricePerUnit value={terms.asking_price} unit={terms.unit} />
                  ),
              },
              {
                label: t('browse.minOrder'),
                value: <Quantity value={terms.min_purchase_quantity} unit={terms.unit} />,
              },
              {
                label: t('browse.available'),
                value: <Quantity value={terms.available_quantity} unit={terms.unit} />,
              },
              { label: t('browse.harvestDate'), value: formatDate(terms.availability_date, lang) },
            ]}
          />
        </CardContent>
      </Card>

      {terms.offer && (
        <Alert>
          <Info className="size-5" aria-hidden="true" />
          <AlertDescription>
            {t('orders.form.fromOffer')}{' '}
            <Quantity value={terms.offer.quantity} unit={terms.offer.unit_code} /> ·{' '}
            <PricePerUnit value={terms.offer.price_per_unit} unit={terms.offer.unit_code} />
          </AlertDescription>
        </Alert>
      )}

      {(formError || errors.root?.server) && (
        <FormAlert>{formError ?? errors.root.server.message}</FormAlert>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('orders.form.yourOrder')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <TextField
            id="order-quantity"
            label={t('orders.form.quantity', { unit })}
            hint={t('orders.form.quantityHint')}
            inputMode="decimal"
            autoComplete="off"
            error={errors.quantity}
            {...register('quantity')}
          />
          <TextField
            id="order-price"
            label={t('orders.form.price', { unit })}
            hint={priceRequired ? t('orders.form.priceRequiredHint') : t('orders.form.priceHint')}
            inputMode="decimal"
            autoComplete="off"
            error={errors.proposed_price}
            {...register('proposed_price')}
          />

          <Field id="order-address" label={t('orders.form.address')} error={errors.address_id}>
            {addresses.length === 0 ? (
              <div className="space-y-2 rounded-md border border-dashed p-4">
                <p className="text-sm">{t('browse.noAddressHelp')}</p>
                <Button asChild variant="outline" className="h-11">
                  <Link to="/account/addresses">{t('browse.addAddress')}</Link>
                </Button>
              </div>
            ) : (
              <Controller
                control={control}
                name="address_id"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger
                      id="order-address"
                      className="h-11 w-full"
                      aria-invalid={errors.address_id ? true : undefined}
                    >
                      <SelectValue placeholder={t('browse.pickAddress')} />
                    </SelectTrigger>
                    <SelectContent>
                      {addresses.map((a) => (
                        <SelectItem key={a.id} value={String(a.id)}>
                          {addressLabel(a, lang)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            )}
          </Field>
          {values.address_id && (
            <DeliveryCheck listingId={terms.listing_id} addressId={values.address_id} />
          )}

          <TextField
            id="order-date"
            type="date"
            min={earliestDeliveryDate(terms.availability_date, today)}
            label={t('orders.form.deliveryDate')}
            hint={t('orders.form.deliveryDateHint')}
            error={errors.requested_delivery_date}
            {...register('requested_delivery_date')}
          />
          <Field
            id="order-note"
            label={t('orders.form.note')}
            error={errors.note}
            hint={t('orders.form.noteHint')}
          >
            <Textarea
              id="order-note"
              rows={3}
              aria-invalid={errors.note ? true : undefined}
              {...register('note')}
            />
          </Field>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-lg">{t('orders.form.summary')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <KeyValueList
            items={[
              {
                label: t('orders.form.summaryQuantity'),
                value: isQuantityText(values.quantity) ? (
                  <Quantity value={values.quantity.trim()} unit={terms.unit} />
                ) : null,
              },
              {
                label: t('orders.form.summaryPrice'),
                value: isPriceText(values.proposed_price) ? (
                  <PricePerUnit value={values.proposed_price.trim()} unit={terms.unit} />
                ) : null,
              },
              {
                label: t('orders.form.summaryDelivery'),
                value: values.requested_delivery_date
                  ? formatDate(values.requested_delivery_date, lang)
                  : null,
              },
              {
                label: t('orders.form.summaryAddress'),
                value: chosenAddress ? addressLabel(chosenAddress, lang) : null,
              },
            ]}
          />
          <p className="rounded-md bg-muted p-3 text-sm">{t('orders.form.totalLater')}</p>
        </CardContent>
      </Card>

      <LoadingButton
        type="submit"
        className="h-11 w-full sm:w-auto"
        pending={createOrder.isPending}
        disabled={suspended || notDelivered}
      >
        {t('orders.form.submit')}
      </LoadingButton>
      {notDelivered && (
        <p className="text-sm text-destructive-text">{t('orders.form.notDeliveredHint')}</p>
      )}
    </form>
  );
}
