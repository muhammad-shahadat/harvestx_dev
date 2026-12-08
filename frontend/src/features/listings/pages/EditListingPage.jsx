import { useRef, useState } from 'react';
import { Controller, useFieldArray, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router';
import { useTranslation } from 'react-i18next';
import { toast } from 'sonner';
import CropPicker from '@/components/common/CropPicker';
import ErrorState from '@/components/common/ErrorState';
import LoadingButton from '@/components/common/LoadingButton';
import LocationPicker from '@/components/common/LocationPicker';
import NotFoundState from '@/components/common/NotFoundState';
import PageHeader from '@/components/common/PageHeader';
import { PageSkeleton } from '@/components/common/Skeletons';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { FormAlert } from '@/features/auth/components/AuthCard';
import TextField from '@/features/auth/components/TextField';
import {
  listingKeys,
  useMyListing,
  useSubmitListing,
  useUpdateListing,
  useUpdateListingContent,
  useUploadRules,
} from '@/features/listings/api';
import Field from '@/features/listings/components/FormField';
import ListingPhotoManager from '@/features/listings/components/ListingPhotoManager';
import { canEditListing } from '@/features/listings/listingActions';
import {
  GRADES,
  OPERATIONAL_EDIT_FIELDS,
  PACKAGING_TYPES,
  REVIEW_EDIT_FIELDS,
  editListingSchema,
  toEditBodies,
  toEditForm,
} from '@/features/listings/schemas';
import { useLang } from '@/hooks/useLang';
import { applyFieldErrors, getErrorMessage, isApiError } from '@/lib/errors';
import { dhakaToday, pickName } from '@/lib/format';

const maskedNotice = (t, saved) => {
  if (saved?.masked_fields?.length > 0) toast.warning(t('newListing.masked'));
};

const sortedPhotos = (revision) => [...(revision?.photos ?? [])].sort((a, b) => a.position - b.position);

function EditForm({ listing, rules }) {
  const { t } = useTranslation();
  const lang = useLang();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateListing = useUpdateListing();
  const updateContent = useUpdateListingContent();
  const submitListing = useSubmitListing();
  // The form starts from the listing once; a refetch must not wipe what the farmer is typing.
  const [initial, setInitial] = useState(() => toEditForm(listing));
  const [photos, setPhotos] = useState(() => sortedPhotos(listing.latest_revision ?? listing.live_revision));
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(editListingSchema),
    defaultValues: initial,
    mode: 'onSubmit',
    reValidateMode: 'onChange',
  });
  const packaging = useFieldArray({ control, name: 'packaging' });
  const unit = { name_bn: listing.unit_name_bn, name_en: listing.unit_name_en };
  const unitName = pickName(unit, lang);
  const latest = listing.latest_revision ?? listing.live_revision;
  const hasDraft = latest.status === 'draft';

  // Watching every field keeps the "needs review" notice honest as the farmer types.
  const current = useWatch({ control });
  const bodies = toEditBodies(initial, { ...initial, ...current, packaging: current.packaging ?? initial.packaging });
  const reviewUnsaved = Boolean(bodies.content);
  const needsReview = hasDraft || reviewUnsaved;
  const refresh = () => queryClient.invalidateQueries({ queryKey: listingKeys.all });

  async function onSave(values) {
    if (savingRef.current) return;
    const { operational, content } = toEditBodies(initial, values);
    if (!operational && !content) {
      toast.info(t('editListing.nothingChanged'));
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    let saved = initial;
    try {
      if (operational) {
        await updateListing.mutateAsync({ id: listing.id, body: operational });
        saved = { ...saved, ...Object.fromEntries(OPERATIONAL_EDIT_FIELDS.map((f) => [f, values[f]])) };
        setInitial(saved);
      }
      if (content) {
        maskedNotice(t, await updateContent.mutateAsync({ id: listing.id, body: content }));
        saved = { ...saved, ...Object.fromEntries(REVIEW_EDIT_FIELDS.map((f) => [f, values[f]])) };
        setInitial(saved);
      }
      toast.success(content ? t('editListing.savedReview') : t('editListing.savedNow'));
    } catch (err) {
      applyFieldErrors(err, setError, [...OPERATIONAL_EDIT_FIELDS, ...REVIEW_EDIT_FIELDS]);
      if (!err.errors?.length) setFormError(getErrorMessage(err, t));
    } finally {
      savingRef.current = false;
      setSaving(false);
      refresh();
    }
  }

  function onSubmitReview() {
    setFormError(null);
    submitListing.mutate(listing.id, {
      onSuccess: () => {
        toast.success(t('newListing.submitted'));
        navigate(`/farmer/listings/${listing.id}`, { replace: true });
      },
      onError: (err) => setFormError(getErrorMessage(err, t)),
    });
  }

  const crops = pickName({ name_bn: latest.crop_name_bn, name_en: latest.crop_name_en }, lang);
  const today = dhakaToday();

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <PageHeader title={t('editListing.title')} subtitle={crops} backTo={`/farmer/listings/${listing.id}`} />
      {(formError || errors.root?.server) && <FormAlert>{formError ?? errors.root.server.message}</FormAlert>}

      <form noValidate onSubmit={(e) => handleSubmit(onSave)(e)} className="space-y-6">
        <Card>
          <CardHeader>
            <CardTitle>{t('editListing.nowTitle')}</CardTitle>
            <CardDescription>{t('editListing.nowHelp')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <TextField id="edit-qty" label={`${t('newListing.quantity')} (${unitName})`} inputMode="decimal" autoComplete="off" error={errors.available_quantity} {...register('available_quantity')} />
              <TextField id="edit-min" label={`${t('newListing.minOrder')} (${unitName})`} inputMode="decimal" autoComplete="off" error={errors.min_purchase_quantity} {...register('min_purchase_quantity')} />
            </div>
            <TextField id="edit-price" label={t('newListing.price')} hint={t('newListing.priceHint')} inputMode="decimal" autoComplete="off" error={errors.asking_price} {...register('asking_price')} />
            <Field id="edit-grade" label={t('newListing.grade')} error={errors.farmer_grade} hint={t('newListing.gradeHint')}>
              <Controller
                control={control}
                name="farmer_grade"
                render={({ field }) => (
                  <Select value={field.value || 'none'} onValueChange={(v) => field.onChange(v === 'none' ? '' : v)}>
                    <SelectTrigger id="edit-grade" className="h-11 w-full">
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
            <TextField id="edit-date" type="date" min={today} label={t('newListing.harvestDate')} hint={t('newListing.harvestDateHint')} error={errors.availability_date} {...register('availability_date')} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>{t('editListing.reviewTitle')}</CardTitle>
            <CardDescription>{t('editListing.reviewHelp')}</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <Field id="edit-crop" label={t('newListing.crop')} error={errors.crop_id}>
              <Controller control={control} name="crop_id" render={({ field }) => <CropPicker id="edit-crop" value={field.value} onChange={field.onChange} />} />
            </Field>
            <TextField id="edit-variety" label={t('newListing.variety')} hint={t('newListing.varietyHint')} error={errors.variety} {...register('variety')} />
            <Field id="edit-description" label={t('newListing.description')} error={errors.description} hint={t('newListing.maskingNote')}>
              <Textarea id="edit-description" rows={5} aria-invalid={errors.description ? true : undefined} {...register('description')} />
            </Field>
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
            <TextField id="edit-pickup" label={t('newListing.pickupArea')} hint={t('newListing.pickupAreaHint')} error={errors.pickup_area} {...register('pickup_area')} />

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
                    <TextField id={`edit-pack-${row.id}`} label={t('newListing.packagingWeight')} inputMode="decimal" error={errors.packaging?.[index]?.weight_kg} {...register(`packaging.${index}.weight_kg`)} />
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
          </CardContent>
        </Card>

        <div className="sticky bottom-0 -mx-4 flex gap-2 border-t bg-background p-4 md:static md:mx-0 md:border-0 md:p-0">
          <LoadingButton type="submit" className="h-11 flex-1 sm:flex-none" pending={saving} disabled={submitListing.isPending}>
            {t('editListing.save')}
          </LoadingButton>
        </div>
      </form>

      <Card>
        <CardHeader>
          <CardTitle>{t('editListing.photosTitle')}</CardTitle>
          <CardDescription>{t('editListing.photosHelp')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ListingPhotoManager
            listingId={listing.id}
            photos={photos}
            rules={rules}
            canReorder={hasDraft}
            onAdded={(photo) => {
              setPhotos((list) => [...list, photo]);
              refresh();
            }}
            onRemoved={(photoId) => setPhotos((list) => list.filter((p) => p.id !== photoId))}
            onChanged={(photo) => {
              setPhotos((list) => list.map((p) => (p.id === photo.id ? photo : p)));
              refresh();
            }}
            onReordered={setPhotos}
          />
          {photos.length > 1 && !hasDraft && <p className="text-sm text-muted-foreground">{t('editListing.reorderNeedsChange')}</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{t('editListing.submitTitle')}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {needsReview ? (
            <Alert>
              <AlertTitle>{t('editListing.needsReview')}</AlertTitle>
              <AlertDescription>
                {listing.live_revision ? t('editListing.needsReviewLive') : t('editListing.needsReviewFirst')}
              </AlertDescription>
            </Alert>
          ) : (
            <p className="text-sm text-muted-foreground">{t('editListing.nothingToSend')}</p>
          )}
          {latest.status === 'pending' && reviewUnsaved && <p className="text-sm text-muted-foreground">{t('editListing.replacesPending')}</p>}
          {reviewUnsaved && <p className="text-sm text-muted-foreground">{t('editListing.saveFirst')}</p>}
          <LoadingButton
            type="button"
            className="h-11 w-full sm:w-auto"
            pending={submitListing.isPending}
            disabled={!hasDraft || reviewUnsaved || saving}
            onClick={onSubmitReview}
          >
            {t('newListing.submit')}
          </LoadingButton>
        </CardContent>
      </Card>
    </div>
  );
}

/** /farmer/listings/:id/edit. Changes that apply now, and changes that wait for review while the live version stays visible. */
export default function EditListingPage() {
  const { id } = useParams();
  const listing = useMyListing(id);
  const rules = useUploadRules();
  if (listing.isPending || rules.isPending) return <PageSkeleton />;
  const failed = listing.isError ? listing : rules.isError ? rules : null;
  if (failed) {
    if (isApiError(failed.error) && failed.error.status === 404) return <NotFoundState />;
    return <ErrorState error={failed.error} onRetry={failed.refetch} />;
  }
  if (!canEditListing(listing.data.status)) return <NotFoundState />;
  return <EditForm listing={listing.data} rules={rules.data} />;
}
