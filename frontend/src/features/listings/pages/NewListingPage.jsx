import { useRef, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import CropPicker from '@/components/common/CropPicker';
import ErrorState from '@/components/common/ErrorState';
import KeyValueList from '@/components/common/KeyValueList';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import UnitSelect from '@/components/common/UnitSelect';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import Stepper from '@/features/applications/components/Stepper';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import { useErrorText } from '@/features/auth/useErrorText';
import { useCrops, useDistricts, useUnits, useUpazilas } from '@/features/browse/masterData';
import {
  useCreateListing,
  useSubmitListing,
  useUpdateListing,
  useUpdateListingContent,
  useUploadRules,
} from '@/features/listings/api';
import ListingPhotoManager from '@/features/listings/components/ListingPhotoManager';
import {
  CONTENT_STEP_FIELDS,
  DETAILS_STEP_FIELDS,
  GRADES,
  PACKAGING_TYPES,
  createListingSchema,
  emptyListingForm,
  toContentStepBody,
  toCreateBody,
  toOperationalBody,
  toPlaceBody,
} from '@/features/listings/schemas';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, getErrorMessage } from '@/lib/errors';
import { dhakaToday, formatDate, formatPricePerUnit, formatQuantity, pickName } from '@/lib/format';

const STEP_KEYS = ['crop', 'details', 'photos', 'review'];
const LAST_STEP = 3;
const STEP_OF_FIELD = Object.fromEntries([
  ...CONTENT_STEP_FIELDS.map((f) => [f, 0]),
  ...DETAILS_STEP_FIELDS.map((f) => [f, 1]),
]);

/** What the server said about hidden contact details or links (FR-14d). */
const maskedNotice = (t, saved) => {
  if (saved?.masked_fields?.length > 0) toast.warning(t('newListing.masked'));
};

function Field({ id, label, error, hint, children }) {
  const errorText = useErrorText()(error);
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      {children}
      {errorText ? <p className="text-sm text-destructive-text">{errorText}</p> : hint ? <p className="text-sm text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function NewListingForm({ rules }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [listingId, setListingId] = useState(null);
  const [photos, setPhotos] = useState([]);
  const [photoError, setPhotoError] = useState(null);
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  // Set before the first await, so a second click in the same moment cannot start a second request.
  const savingRef = useRef(false);
  const createListing = useCreateListing();
  const updateContent = useUpdateListingContent();
  const updateListing = useUpdateListing();
  const submitListing = useSubmitListing();

  const {
    register,
    control,
    handleSubmit,
    trigger,
    setError,
    getValues,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(createListingSchema),
    defaultValues: emptyListingForm,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const packaging = useFieldArray({ control, name: 'packaging' });
  const values = useWatch({ control });
  const crops = useCrops();
  const units = useUnits();
  const districts = useDistricts();
  const upazilas = useUpazilas(values.district_id);
  const stepLabels = STEP_KEYS.map((key) => t(`newListing.steps.${key}`));
  const today = dhakaToday();

  const fail = (err) => {
    applyFieldErrors(err, setError, [...CONTENT_STEP_FIELDS, ...DETAILS_STEP_FIELDS]);
    const fieldSteps = (err.errors ?? []).map((e) => STEP_OF_FIELD[e.field]).filter((s) => s !== undefined);
    if (fieldSteps.length > 0) setStep(Math.min(...fieldSteps));
    if (!err.errors?.length) setFormError(getErrorMessage(err, t));
  };

  async function saveDraft(fields) {
    if (savingRef.current) return false;
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      const current = getValues();
      if (!listingId) {
        // The server needs the crop, unit, place, quantities and date together to make the draft.
        if (fields === DETAILS_STEP_FIELDS) {
          const saved = await createListing.mutateAsync(toCreateBody(current));
          setListingId(saved.id);
          maskedNotice(t, saved);
        }
      } else if (fields === CONTENT_STEP_FIELDS) {
        maskedNotice(t, await updateContent.mutateAsync({ id: listingId, body: toContentStepBody(current) }));
      } else {
        maskedNotice(t, await updateContent.mutateAsync({ id: listingId, body: toPlaceBody(current) }));
        await updateListing.mutateAsync({ id: listingId, body: toOperationalBody(current) });
      }
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }

  async function next() {
    if (step === 0) {
      if (!(await trigger(CONTENT_STEP_FIELDS))) return;
      if (listingId && !(await saveDraft(CONTENT_STEP_FIELDS))) return;
      setStep(1);
    } else if (step === 1) {
      if (!(await trigger(DETAILS_STEP_FIELDS))) return;
      // The content fields are valid too (step 0 was passed), so the first save sends them all.
      if (!(await saveDraft(DETAILS_STEP_FIELDS))) return;
      setStep(2);
    } else if (step === 2) {
      if (photos.length < 1) {
        setPhotoError(t('newListing.photosRequired'));
        return;
      }
      setPhotoError(null);
      setStep(3);
    }
  }

  const onSubmit = () => {
    if (!listingId) return;
    setFormError(null);
    submitListing.mutate(listingId, {
      onSuccess: () => {
        toast.success(t('newListing.submitted'));
        navigate(`/farmer/listings/${listingId}`, { replace: true });
      },
      onError: (err) => {
        if (err.code === 'PHOTO_REPLACEMENT_REQUIRED' || err.errors?.some((e) => e.field === 'photos')) setStep(2);
        setFormError(getErrorMessage(err, t));
      },
    });
  };

  const unit = units.data?.find((u) => String(u.id) === String(values.unit_id));
  const cropName = pickName(crops.data?.find((c) => String(c.id) === String(values.crop_id)), lang);
  const placeName = [
    pickName(upazilas.data?.find((u) => String(u.id) === String(values.upazila_id)), lang),
    pickName(districts.data?.find((d) => String(d.id) === String(values.district_id)), lang),
  ]
    .filter(Boolean)
    .join(', ');
  const flagged = photos.some((p) => p.ai_result && !['match', 'pending'].includes(p.ai_result));
  const busy = saving || submitListing.isPending;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('newListing.title')} subtitle={t('newListing.subtitle')} backTo="/farmer/listings" />
      <Stepper steps={stepLabels} current={step} />
      {(formError || errors.root?.server) && <FormAlert>{formError ?? errors.root.server.message}</FormAlert>}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step === LAST_STEP) handleSubmit(onSubmit)(e);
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
                <Field id="listing-crop" label={t('newListing.crop')} error={errors.crop_id}>
                  <Controller
                    control={control}
                    name="crop_id"
                    render={({ field }) => <CropPicker id="listing-crop" value={field.value} onChange={field.onChange} />}
                  />
                </Field>
                <TextField id="listing-variety" label={t('newListing.variety')} hint={t('newListing.varietyHint')} error={errors.variety} {...register('variety')} />
                <Field id="listing-description" label={t('newListing.description')} error={errors.description} hint={t('newListing.maskingNote')}>
                  <Textarea id="listing-description" rows={5} aria-invalid={errors.description ? true : undefined} {...register('description')} />
                </Field>
              </>
            )}

            {step === 1 && (
              <>
                <Field id="listing-unit" label={t('newListing.unit')} error={errors.unit_id} hint={t('newListing.unitHint')}>
                  <Controller control={control} name="unit_id" render={({ field }) => <UnitSelect id="listing-unit" value={field.value} onChange={field.onChange} />} />
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <TextField id="listing-qty" label={t('newListing.quantity')} inputMode="decimal" autoComplete="off" error={errors.available_quantity} {...register('available_quantity')} />
                  <TextField id="listing-min" label={t('newListing.minOrder')} inputMode="decimal" autoComplete="off" error={errors.min_purchase_quantity} {...register('min_purchase_quantity')} />
                </div>
                <TextField id="listing-price" label={t('newListing.price')} hint={t('newListing.priceHint')} inputMode="decimal" autoComplete="off" error={errors.asking_price} {...register('asking_price')} />
                <Field id="listing-grade" label={t('newListing.grade')} error={errors.farmer_grade} hint={t('newListing.gradeHint')}>
                  <Controller
                    control={control}
                    name="farmer_grade"
                    render={({ field }) => (
                      <Select value={field.value || 'none'} onValueChange={(v) => field.onChange(v === 'none' ? '' : v)}>
                        <SelectTrigger id="listing-grade" className="h-11 w-full">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="none">{t('newListing.gradeNone')}</SelectItem>
                          {GRADES.map((g) => (
                            <SelectItem key={g} value={g}>
                              {t(`farmerListings.gradeValue.${g}`)}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </Field>
                <TextField id="listing-date" type="date" min={today} label={t('newListing.harvestDate')} hint={t('newListing.harvestDateHint')} error={errors.availability_date} {...register('availability_date')} />
                <Controller
                  control={control}
                  name="district_id"
                  render={({ field: district }) => (
                    <Controller
                      control={control}
                      name="upazila_id"
                      render={({ field: upazila }) => (
                        <Field id="location-district" label={t('newListing.location')} error={errors.district_id ?? errors.upazila_id}>
                          <LocationPicker
                            value={{ district_id: district.value, upazila_id: upazila.value }}
                            onChange={(n) => {
                              district.onChange(n.district_id);
                              upazila.onChange(n.upazila_id);
                            }}
                          />
                        </Field>
                      )}
                    />
                  )}
                />
                <TextField id="listing-pickup" label={t('newListing.pickupArea')} hint={t('newListing.pickupAreaHint')} error={errors.pickup_area} {...register('pickup_area')} />

                <fieldset className="space-y-3">
                  <legend className="text-sm font-medium">{t('newListing.packaging')}</legend>
                  <p className="text-sm text-muted-foreground">{t('newListing.packagingHint')}</p>
                  {packaging.fields.map((row, index) => (
                    <div key={row.id} className="flex items-start gap-2">
                      <div className="grid flex-1 gap-2 sm:grid-cols-2">
                        <Controller
                          control={control}
                          name={`packaging.${index}.packaging_type`}
                          render={({ field }) => (
                            <Select value={field.value} onValueChange={field.onChange}>
                              <SelectTrigger className="h-11 w-full" aria-label={t('newListing.packagingType')}>
                                <SelectValue placeholder={t('newListing.packagingType')} />
                              </SelectTrigger>
                              <SelectContent>
                                {PACKAGING_TYPES.map((type) => (
                                  <SelectItem key={type} value={type}>
                                    {t(`listing.packagingTypes.${type}`)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          )}
                        />
                        <TextField id={`pack-${row.id}`} label={t('newListing.packagingWeight')} inputMode="decimal" error={errors.packaging?.[index]?.weight_kg} {...register(`packaging.${index}.weight_kg`)} />
                      </div>
                      <Button type="button" variant="ghost" size="icon" className="mt-8 size-11" aria-label={t('newListing.packagingRemove')} onClick={() => packaging.remove(index)}>
                        <Trash2 className="size-5" aria-hidden="true" />
                      </Button>
                    </div>
                  ))}
                  {packaging.fields.length < 10 && (
                    <Button type="button" variant="outline" className="h-11" onClick={() => packaging.append({ packaging_type: 'sack', weight_kg: '' })}>
                      <Plus className="size-5" aria-hidden="true" />
                      {t('newListing.packagingAdd')}
                    </Button>
                  )}
                </fieldset>
              </>
            )}

            {step === 2 && (
              <>
                <p className="text-sm text-muted-foreground">{t('newListing.photosHelp')}</p>
                <ListingPhotoManager
                  listingId={listingId}
                  photos={photos}
                  rules={rules}
                  onAdded={(photo) => {
                    setPhotoError(null);
                    setPhotos((list) => [...list, photo]);
                  }}
                  onRemoved={(id) => setPhotos((list) => list.filter((p) => p.id !== id))}
                />
                {photoError && <p role="alert" className="text-sm text-destructive-text">{photoError}</p>}
              </>
            )}

            {step === 3 && (
              <>
                <KeyValueList
                  items={[
                    { label: t('newListing.crop'), value: cropName },
                    { label: t('newListing.variety'), value: values.variety },
                    { label: t('newListing.description'), value: values.description },
                    { label: t('newListing.quantity'), value: formatQuantity(values.available_quantity, unit, lang) },
                    { label: t('newListing.minOrder'), value: formatQuantity(values.min_purchase_quantity, unit, lang) },
                    {
                      label: t('newListing.price'),
                      value: values.asking_price ? formatPricePerUnit(values.asking_price, unit, lang) : t('newListing.negotiable'),
                    },
                    { label: t('newListing.grade'), value: values.farmer_grade ? t(`farmerListings.gradeValue.${values.farmer_grade}`) : '' },
                    { label: t('newListing.harvestDate'), value: formatDate(values.availability_date, lang) },
                    { label: t('newListing.location'), value: placeName },
                    { label: t('newListing.pickupArea'), value: values.pickup_area },
                    {
                      label: t('newListing.packaging'),
                      value: values.packaging.map((p) => `${t(`listing.packagingTypes.${p.packaging_type}`)} · ${p.weight_kg} kg`).join(', '),
                    },
                    { label: t('newListing.steps.photos'), value: t('newListing.photoCount', { count: photos.length }) },
                  ]}
                />
                <ul className="grid grid-cols-3 gap-2">
                  {photos.map((p) => (
                    <li key={p.id}>
                      <img src={p.url} alt={t('listingPhotos.alt')} className="aspect-square w-full rounded-md object-cover" />
                    </li>
                  ))}
                </ul>
                {flagged && (
                  <Alert>
                    <AlertDescription>{t('newListing.flaggedNote')}</AlertDescription>
                  </Alert>
                )}
                <p className="text-sm text-muted-foreground">{t('newListing.submitHelp')}</p>
              </>
            )}
          </CardContent>
        </Card>

        <div className="sticky bottom-0 -mx-4 flex gap-2 border-t bg-background p-4 md:static md:mx-0 md:border-0 md:p-0">
          {step > 0 && (
            <Button type="button" variant="outline" className="h-11 flex-1 sm:flex-none" disabled={busy} onClick={() => setStep(step - 1)}>
              {t('common.back')}
            </Button>
          )}
          <LoadingButton type="submit" className="h-11 flex-1 sm:flex-none" pending={busy}>
            {step === LAST_STEP ? t('newListing.submit') : t('newListing.next')}
          </LoadingButton>
        </div>
      </form>
    </div>
  );
}

/** /farmer/listings/new. A four-step wizard; the draft is made once, when the farmer leaves step 2. */
export default function NewListingPage() {
  const rules = useUploadRules();
  if (rules.isPending) return <PageSkeleton />;
  if (rules.isError) return <ErrorState error={rules.error} onRetry={rules.refetch} />;
  return <NewListingForm rules={rules.data} />;
}
