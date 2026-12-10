import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import ErrorState from '@/components/common/ErrorState';
import FileUploader from '@/components/common/FileUploader';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import Stepper from '@/features/applications/components/Stepper';
import { useOwnApplications, useSubmitApplication } from '@/features/applications/api';
import { farmerDefaults, resubmittable } from '@/features/applications/prefill';
import {
  FARMER_DOCUMENTS,
  FARMER_STEP_FIELDS,
  buildApplicationFormData,
  checkFarmerPhotos,
  farmerSchema,
  normalizeCardNumber,
} from '@/features/applications/schemas';
import { useDocumentSlots } from '@/features/applications/useDocumentSlots';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useDistricts, useUpazilas } from '@/features/browse/masterData';
import { useAuthStore } from '@/stores/authStore';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { APPLICATION_FILE_RULES } from '@/lib/files';
import { pickName } from '@/lib/format';

const FIELDS = ['full_name', 'district_id', 'upazila_id', 'farm_address', 'farmer_card_number'];
const STEP_OF_FIELD = { full_name: 0, farm_address: 0, farmer_card_number: 0, district_id: 1, upazila_id: 1 };
const LAST_STEP = 3;

function FarmerForm({ defaults }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const errorText = useErrorText();
  const submitApplication = useSubmitApplication('farmer');
  const documents = useDocumentSlots(FARMER_DOCUMENTS.map((d) => d.name));
  const [step, setStep] = useState(0);
  const [photoError, setPhotoError] = useState(null);
  const {
    register,
    control,
    handleSubmit,
    trigger,
    setError,
    getValues,
    formState: { errors },
  } = useForm({ resolver: zodResolver(farmerSchema), defaultValues: defaults, mode: 'onSubmit', reValidateMode: 'onChange' });

  const districts = useDistricts();
  const values = getValues();
  const upazilas = useUpazilas(values.district_id);
  const stepLabels = ['details', 'location', 'photos', 'review'].map((key) => t(`applications.farmer.steps.${key}`));

  async function next() {
    if (step < FARMER_STEP_FIELDS.length) {
      if (await trigger(FARMER_STEP_FIELDS[step])) setStep(step + 1);
      return;
    }
    // Step 2, the photos.
    const problem = checkFarmerPhotos(documents.slots);
    setPhotoError(problem);
    if (!problem) setStep(LAST_STEP);
  }

  const onSubmit = (formValues) => {
    documents.startUpload();
    submitApplication.mutate(
      {
        formData: buildApplicationFormData('farmer', formValues, documents.files()),
        onProgress: documents.setProgress,
      },
      {
        onSuccess: () => {
          documents.finish();
          toast.success(t('applications.submitted'));
          navigate('/applications', { replace: true });
        },
        onError: (err) => {
          documents.fail(err, t);
          const placed = applyFieldErrors(err, setError, FIELDS);
          const fieldSteps = (err.errors ?? []).map((e) => STEP_OF_FIELD[e.field]).filter((s) => s !== undefined);
          if (fieldSteps.length > 0) setStep(Math.min(...fieldSteps));
          else if (placed && (err.errors ?? []).some((e) => FARMER_DOCUMENTS.some((d) => d.name === e.field))) setStep(2);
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
  const districtName = pickName(districts.data?.find((d) => String(d.id) === String(values.district_id)), lang);
  const upazilaName = pickName(upazilas.data?.find((u) => String(u.id) === String(values.upazila_id)), lang);
  const cardDigits = normalizeCardNumber(values.farmer_card_number);

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('applications.farmer.title')} subtitle={t('applications.farmer.intro')} backTo="/apply" />
      <Stepper steps={stepLabels} current={step} />
      {(formMessage || errors.root?.server) && <FormAlert>{formMessage ?? errors.root.server.message}</FormAlert>}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === LAST_STEP) submit(e);
          else next();
        }}
        className="space-y-6"
      >
        <Card>
          <CardHeader>
            <CardTitle>{stepLabels[step]}</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {step === 0 && (
              <>
                <TextField id="farmer-name" label={t('auth.fullName')} autoComplete="name" error={errors.full_name} {...register('full_name')} />
                <TextField
                  id="farmer-farm"
                  label={t('applications.farmer.farmAddress')}
                  hint={t('applications.farmer.farmAddressHint')}
                  error={errors.farm_address}
                  {...register('farm_address')}
                />
                <TextField
                  id="farmer-card"
                  label={t('applications.farmer.cardNumber')}
                  hint={t('applications.farmer.cardNumberHint')}
                  inputMode="numeric"
                  autoComplete="off"
                  error={errors.farmer_card_number}
                  {...register('farmer_card_number')}
                />
              </>
            )}
            {step === 1 && (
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
            )}
            {step === 2 && (
              <>
                <p className="text-sm text-muted-foreground">{t('applications.farmer.photosHelp')}</p>
                <FileUploader
                  label={t('applications.farmer.cardFront')}
                  required
                  capture
                  {...APPLICATION_FILE_RULES}
                  items={documents.slots.farmer_card_front}
                  onChange={(items) => {
                    setPhotoError(null);
                    documents.setItems('farmer_card_front', items);
                  }}
                  onRetry={() => submit()}
                  error={photoError ? t(photoError) : undefined}
                />
                <FileUploader
                  label={t('applications.farmer.cardBack')}
                  capture
                  {...APPLICATION_FILE_RULES}
                  items={documents.slots.farmer_card_back}
                  onChange={(items) => documents.setItems('farmer_card_back', items)}
                  onRetry={() => submit()}
                />
              </>
            )}
            {step === LAST_STEP && (
              <>
                <p className="text-sm text-muted-foreground">{t('applications.farmer.reviewHelp')}</p>
                <KeyValueList
                  items={[
                    { label: t('auth.fullName'), value: values.full_name },
                    { label: t('applications.farmer.farmAddress'), value: values.farm_address },
                    {
                      label: t('applications.farmer.cardNumber'),
                      // Only the last four digits are shown back.
                      value: cardDigits ? `••••${cardDigits.slice(-4)}` : '',
                    },
                    { label: t('location.district'), value: districtName },
                    { label: t('location.upazila'), value: upazilaName },
                  ]}
                />
                {FARMER_DOCUMENTS.filter((d) => documents.slots[d.name].length > 0).map((d) => (
                  <FileUploader
                    key={d.name}
                    label={t(d.name === 'farmer_card_front' ? 'applications.farmer.cardFront' : 'applications.farmer.cardBack')}
                    {...APPLICATION_FILE_RULES}
                    items={documents.slots[d.name]}
                    onChange={(items) => documents.setItems(d.name, items)}
                    onRetry={() => submit()}
                    disabled={submitApplication.isPending}
                  />
                ))}
              </>
            )}
          </CardContent>
        </Card>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-between">
          {step > 0 ? (
            <Button type="button" variant="outline" className="h-11" disabled={submitApplication.isPending} onClick={() => setStep(step - 1)}>
              {t('common.back')}
            </Button>
          ) : (
            <Button asChild variant="outline" className="h-11">
              <Link to="/apply">{t('common.cancel')}</Link>
            </Button>
          )}
          {step < LAST_STEP ? (
            <Button type="submit" className="h-11">
              {t('common.next')}
            </Button>
          ) : (
            <LoadingButton type="submit" className="h-11" pending={submitApplication.isPending}>
              {t('applications.send')}
            </LoadingButton>
          )}
        </div>
      </form>
    </div>
  );
}

/** /apply/farmer: details, location, card photos, review and send (multipart). */
export default function FarmerApplicationPage() {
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
  const from = params.get('resubmit') ? resubmittable(applications.data, 'farmer') : null;
  return <FarmerForm defaults={farmerDefaults(from, me.full_name)} />;
}
