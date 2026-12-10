import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import Quantity from '@/components/common/Quantity';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Textarea } from '@/components/ui/textarea';
import { useErrorMessage } from '@/features/admin/useErrorMessage';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useCreateComplaint } from '@/features/complaints/api';
import EvidenceUploader from '@/features/complaints/components/EvidenceUploader';
import { COMPLAINT_TYPES, complaintBlock } from '@/features/complaints/complaintRules';
import {
  COMPLAINT_FORM_FIELDS,
  COMPLAINT_TEXT_MAX,
  complaintSchema,
  emptyComplaintForm,
  toComplaintFormData,
} from '@/features/complaints/schemas';
import { useEvidenceItems } from '@/features/complaints/useEvidenceItems';
import { useUnitFor } from '@/features/listings/unitLookup';
import { useOrder } from '@/features/orders/api';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, isApiError } from '@/lib/errors';
import { pickName } from '@/lib/format';

/** Whether a failure is the connection or the server rather than a refusal: the photos can simply be sent again. */
const isRetryable = (err) => isApiError(err) && (err.status === 0 || err.status >= 500);

/**
 * /orders/:id/complaint: the buyer reports a problem with a delivery, inside the inspection period. The type, the
 * description, how much was affected and up to five photos go in one request; the photos show one progress bar. When the
 * period has ended (or the order has no delivery to inspect) the form is not shown and the page says why.
 */
export default function ComplaintFormPage() {
  const { t } = useTranslation();
  const lang = useLang();
  const { id } = useParams();
  const navigate = useNavigate();
  const errorMessage = useErrorMessage();
  const errorText = useErrorText();
  const unitFor = useUnitFor();
  const orderQuery = useOrder(id);
  const create = useCreateComplaint();
  const evidence = useEvidenceItems();
  const [formError, setFormError] = useState(null);
  const [last, setLast] = useState(null);
  const order = orderQuery.data;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(complaintSchema(order)),
    defaultValues: emptyComplaintForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });

  const description = useWatch({ control, name: 'description' });

  if (orderQuery.isPending) return <PageSkeleton />;
  if (orderQuery.isError) {
    if (isApiError(orderQuery.error) && orderQuery.error.status === 404) return <NotFoundState />;
    return <ErrorState error={orderQuery.error} onRetry={orderQuery.refetch} />;
  }

  const unit = unitFor(order);
  const unitName = typeof unit === 'string' ? unit : pickName(unit, lang);
  const block = complaintBlock(order);
  const orderPath = `/orders/${id}`;

  function send(values) {
    setLast(values);
    setFormError(null);
    evidence.begin();
    create.mutate(
      {
        orderId: id,
        formData: toComplaintFormData(values, evidence.files),
        onProgress: evidence.progress,
      },
      {
        onSuccess: (complaint) => {
          toast.success(t('complaints.form.done'));
          navigate(`/complaints/${complaint.id}`, { replace: true });
        },
        onError: (err) => {
          if (isRetryable(err)) {
            evidence.failRetryable(errorMessage(err));
            return;
          }
          evidence.failReady();
          if (err.status === 422 && applyFieldErrors(err, setError, COMPLAINT_FORM_FIELDS)) return;
          // A 409 means the order changed under the buyer (the period ended, someone accepted): it was read again, and
          // the page now says why the form is closed.
          setFormError(errorMessage(err));
        },
      },
    );
  }

  const retry = () => last && send(last);
  const busy = create.isPending;
  const alert = formError ?? errors.root?.server?.message;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader
        title={t('complaints.form.title')}
        subtitle={t('complaints.form.subtitle', { number: order.order_number })}
        backTo={orderPath}
      />

      {block ? (
        <Alert role="status">
          <Info aria-hidden="true" />
          <AlertDescription className="space-y-3">
            <p>{t(`complaints.form.blocked.${block}`)}</p>
            <Button asChild variant="outline" className="h-11">
              <Link to={block === 'complained' ? '/complaints' : orderPath}>
                {t(block === 'complained' ? 'complaints.form.seeComplaints' : 'complaints.form.backToOrder')}
              </Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <form noValidate onSubmit={handleSubmit(send)} className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('complaints.form.typeTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <Controller
                control={control}
                name="type"
                render={({ field }) => (
                  <RadioGroup
                    value={field.value}
                    onValueChange={field.onChange}
                    disabled={busy}
                    aria-label={t('complaints.form.typeTitle')}
                    aria-invalid={errors.type ? true : undefined}
                  >
                    {COMPLAINT_TYPES.map((value) => (
                      <div key={value} className="flex min-h-11 items-start gap-3 rounded-md border p-3">
                        <RadioGroupItem value={value} id={`complaint-type-${value}`} className="mt-1" />
                        <Label htmlFor={`complaint-type-${value}`} className="flex-1 flex-col items-start gap-0.5">
                          <span className="font-medium">{t(`complaints.types.${value}`)}</span>
                          <span className="text-sm font-normal text-muted-foreground">
                            {t(`complaints.typeHints.${value}`)}
                          </span>
                        </Label>
                      </div>
                    ))}
                  </RadioGroup>
                )}
              />
              {errors.type && (
                <p className="text-sm text-destructive-text">{errorText(errors.type)}</p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-lg">{t('complaints.form.detailsTitle')}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="complaint-description">{t('complaints.form.description')}</Label>
                <Textarea
                  id="complaint-description"
                  rows={5}
                  maxLength={COMPLAINT_TEXT_MAX}
                  disabled={busy}
                  aria-invalid={errors.description ? true : undefined}
                  {...register('description')}
                />
                <div className="flex justify-between gap-3 text-sm">
                  <p className="text-destructive-text">{errorText(errors.description)}</p>
                  <p className="text-muted-foreground tabular-nums">
                    {(description ?? '').length}/{COMPLAINT_TEXT_MAX}
                  </p>
                </div>
              </div>
              <TextField
                id="complaint-quantity"
                label={t('complaints.form.affectedQuantity', { unit: unitName })}
                hint={
                  <>
                    {t('complaints.form.ordered')} <Quantity value={order.quantity} unit={unit} />
                  </>
                }
                inputMode="decimal"
                autoComplete="off"
                disabled={busy}
                error={errors.affected_quantity}
                {...register('affected_quantity')}
              />
              <EvidenceUploader
                items={evidence.items}
                onChange={evidence.setItems}
                onRetry={retry}
                disabled={busy}
                error={errorText(errors.evidence)}
              />
            </CardContent>
          </Card>

          <Alert>
            <Info aria-hidden="true" />
            <AlertDescription>{t('complaints.form.effect')}</AlertDescription>
          </Alert>
          {alert && (
            <Alert variant="destructive" role="alert">
              <AlertDescription>{t(alert, { defaultValue: alert })}</AlertDescription>
            </Alert>
          )}
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button asChild type="button" variant="outline" className="h-11">
              <Link to={orderPath}>{t('common.cancel')}</Link>
            </Button>
            <LoadingButton type="submit" className="h-11" pending={busy}>
              {t('complaints.form.submit')}
            </LoadingButton>
          </div>
        </form>
      )}
    </div>
  );
}
