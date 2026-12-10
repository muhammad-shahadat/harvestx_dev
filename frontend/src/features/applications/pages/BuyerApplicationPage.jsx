import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import FileUploader from '@/components/common/FileUploader';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useOwnApplications, useSubmitApplication } from '@/features/applications/api';
import { buyerDefaults, resubmittable } from '@/features/applications/prefill';
import { BUSINESS_TYPES, BUYER_DOCUMENTS, buildApplicationFormData, buyerSchema } from '@/features/applications/schemas';
import { useDocumentSlots } from '@/features/applications/useDocumentSlots';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useAuthStore } from '@/stores/authStore';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { APPLICATION_FILE_RULES } from '@/lib/files';

const FIELDS = ['business_name', 'business_type', 'contact_person', 'mobile', 'address_line', 'district_id', 'upazila_id'];

function BuyerForm({ defaults }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const submitApplication = useSubmitApplication('buyer');
  const documents = useDocumentSlots(BUYER_DOCUMENTS.map((d) => d.name));
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({ resolver: zodResolver(buyerSchema), defaultValues: defaults, mode: 'onSubmit', reValidateMode: 'onChange' });

  const onSubmit = (values) => {
    documents.startUpload();
    submitApplication.mutate(
      { formData: buildApplicationFormData('buyer', values, documents.files()), onProgress: documents.setProgress },
      {
        onSuccess: () => {
          documents.finish();
          toast.success(t('applications.submitted'));
          navigate('/applications', { replace: true });
        },
        onError: (err) => {
          documents.fail(err, t);
          applyFieldErrors(err, setError, FIELDS);
        },
      },
    );
  };
  const submit = handleSubmit(onSubmit);

  const err = submitApplication.error;
  const formMessage =
    err && !err.errors?.length
      ? err.code === 'APPLICATION_PENDING'
        ? t('applications.pendingNotice')
        : getErrorMessage(err, t)
      : null;
  const busy = submitApplication.isPending;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('applications.buyer.title')} subtitle={t('applications.buyer.intro')} backTo="/apply" />
      {(formMessage || errors.root?.server) && <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>}
      <form onSubmit={submit} noValidate className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('applications.buyer.business')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <TextField id="buyer-business" label={t('applications.buyer.businessName')} error={errors.business_name} {...register('business_name')} />
            <Controller
              control={control}
              name="business_type"
              render={({ field }) => (
                <div className="space-y-2">
                  <Label htmlFor="buyer-type">{t('applications.buyer.businessType')}</Label>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="buyer-type" className="h-11 w-full" aria-invalid={errors.business_type ? true : undefined}>
                      <SelectValue placeholder={t('applications.buyer.pickType')} />
                    </SelectTrigger>
                    <SelectContent>
                      {BUSINESS_TYPES.map((type) => (
                        <SelectItem key={type} value={type}>
                          {t(`applications.businessType.${type}`)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {errors.business_type && <p className="text-sm text-destructive-text">{errorText(errors.business_type)}</p>}
                </div>
              )}
            />
            <TextField id="buyer-contact" label={t('applications.buyer.contactPerson')} autoComplete="name" error={errors.contact_person} {...register('contact_person')} />
            <TextField
              id="buyer-mobile"
              label={t('applications.buyer.mobile')}
              type="tel"
              inputMode="tel"
              placeholder="01XXXXXXXXX"
              hint={t('auth.mobileHint')}
              error={errors.mobile}
              {...register('mobile')}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('applications.buyer.location')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <Controller
              control={control}
              name="district_id"
              render={({ field: district }) => (
                <Controller
                  control={control}
                  name="upazila_id"
                  render={({ field: upazila }) => (
                    <div className="space-y-2">
                      <LocationPicker
                        value={{ district_id: district.value, upazila_id: upazila.value }}
                        onChange={(next) => {
                          district.onChange(next.district_id);
                          upazila.onChange(next.upazila_id);
                        }}
                      />
                      {(errors.district_id || errors.upazila_id) && (
                        <p className="text-sm text-destructive-text">{errorText(errors.district_id ?? errors.upazila_id)}</p>
                      )}
                    </div>
                  )}
                />
              )}
            />
            <TextField id="buyer-address" label={t('applications.buyer.addressLine')} error={errors.address_line} {...register('address_line')} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('applications.buyer.documents')}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">{t('applications.buyer.documentsHelp')}</p>
            <FileUploader
              label={t('applications.buyer.tradeLicense')}
              {...APPLICATION_FILE_RULES}
              items={documents.slots.trade_license}
              onChange={(items) => documents.setItems('trade_license', items)}
              onRetry={() => submit()}
              disabled={busy}
            />
            <FileUploader
              label={t('applications.buyer.otherDocuments')}
              {...APPLICATION_FILE_RULES}
              maxCount={3}
              items={documents.slots.other}
              onChange={(items) => documents.setItems('other', items)}
              onRetry={() => submit()}
              disabled={busy}
            />
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          <Button asChild variant="outline" className="h-11">
            <Link to="/apply">{t('common.cancel')}</Link>
          </Button>
          <LoadingButton type="submit" className="h-11" pending={busy}>
            {t('applications.send')}
          </LoadingButton>
        </div>
      </form>
    </div>
  );
}

/** /apply/buyer: one form with business, location and optional documents (multipart). */
export default function BuyerApplicationPage() {
  const { t } = useTranslation();
  const [params] = useSearchParams();
  const me = useAuthStore((s) => s.user);
  const applications = useOwnApplications();

  if (applications.isPending) return <PageSkeleton />;
  if (applications.isError) return <ErrorState error={applications.error} onRetry={applications.refetch} />;
  if (applications.data.some((a) => a.status === 'pending')) {
    return (
      <div className="mx-auto max-w-2xl space-y-4">
        <Alert>
          <AlertDescription>{t('applications.pendingNotice')}</AlertDescription>
        </Alert>
        <Button asChild className="h-11">
          <Link to="/applications">{t('applications.historyTitle')}</Link>
        </Button>
      </div>
    );
  }
  if (!me) return <Navigate to="/login" replace />;
  const from = params.get('resubmit') ? resubmittable(applications.data, 'buyer') : null;
  return <BuyerForm defaults={buyerDefaults(from, me.full_name)} />;
}
