import { useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Camera, CircleAlert, GripVertical, Images, RotateCw, ScanSearch, Send, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import StatusBadge from '@/components/common/StatusBadge';
import { Button } from '@/components/ui/button';
import { Progress } from '@/components/ui/progress';
import {
  useDeleteListingPhoto,
  useRecheckListingPhoto,
  useReorderListingPhotos,
  useSendPhotoToReview,
  useUploadListingPhoto,
} from '@/features/listings/api';
import { buildPhotoFormData, checkPhotoType, compressPhoto, currentPosition } from '@/features/listings/photoUpload';
import { getErrorMessage } from '@/lib/errors';
import { newFileId, formatFileSize } from '@/lib/files';

const MIN_YEAR_MS = Date.UTC(2000, 0, 1);

/** The time a photo was taken: now for the camera, the file's own date for the gallery (the server wants 2000 to 2099). */
const capturedAt = (file, source) => {
  const time = source === 'gallery' && file.lastModified >= MIN_YEAR_MS ? file.lastModified : Date.now();
  return new Date(time).toISOString();
};

/**
 * The photos of one listing: pick from the camera or the gallery, check, shrink, send one by one with a progress bar and a
 * retry, show the automated check result of each saved photo, delete, and (when `canReorder`) change the order by dragging
 * or with the arrow buttons. A failed check can be run again; a doubtful one can be sent to an administrator.
 * `photos` are the saved photos (from the upload responses or the listing detail); the owner keeps them and hears about
 * changes through `onAdded(photo)`, `onRemoved(photoId)`, `onChanged(photo)` (a photo with a new check state) and
 * `onReordered(photos)` (the new order, called at once and again with the old order if the server refuses). `rules` is the answer of GET /listing-upload-rules.
 */
export default function ListingPhotoManager({
  listingId,
  photos,
  rules,
  onAdded,
  onRemoved,
  onChanged,
  onReordered,
  canReorder = false,
  disabled = false,
}) {
  const { t } = useTranslation();
  const upload = useUploadListingPhoto();
  const remove = useDeleteListingPhoto();
  const reorder = useReorderListingPhotos();
  const recheck = useRecheckListingPhoto();
  const sendToReview = useSendPhotoToReview();
  const [dragId, setDragId] = useState(null);
  const [working, setWorking] = useState(null);
  const cameraRef = useRef(null);
  const galleryRef = useRef(null);
  const [pending, setPending] = useState([]);
  const [problems, setProblems] = useState([]);
  const [removeError, setRemoveError] = useState(null);

  const patch = (id, change) => setPending((list) => list.map((item) => (item.id === id ? { ...item, ...change } : item)));
  const taken = photos.length + pending.length;
  const full = taken >= rules.max_count;

  async function send(item) {
    patch(item.id, { status: 'uploading', progress: 0, error: null });
    try {
      // Compression is the first part of the bar, the upload the rest.
      const file = await compressPhoto(item.file, rules, (p) => patch(item.id, { progress: Math.round(p * 0.3) }));
      if (file.size > rules.max_bytes) {
        patch(item.id, { status: 'error', error: t('listingPhotos.tooLarge', { max: formatFileSize(rules.max_bytes) }), final: true });
        return;
      }
      const position = item.source === 'camera' ? await currentPosition() : null;
      const formData = buildPhotoFormData(file, { source: item.source, capturedAt: capturedAt(item.file, item.source), position });
      const photo = await upload.mutateAsync({
        id: listingId,
        formData,
        onProgress: (p) => patch(item.id, { progress: 30 + Math.round(p * 0.7) }),
      });
      setPending((list) => list.filter((x) => x.id !== item.id));
      onAdded(photo);
    } catch (err) {
      patch(item.id, { status: 'error', error: getErrorMessage(err, t) });
    }
  }

  async function addFiles(fileList, source) {
    const picked = Array.from(fileList ?? []);
    const found = [];
    const accepted = [];
    for (const file of picked) {
      if (checkPhotoType(file, rules)) found.push(t('fileUploader.wrongType', { name: file.name }));
      else accepted.push(file);
    }
    const room = Math.max(rules.max_count - taken, 0);
    if (accepted.length > room) found.push(t('fileUploader.tooMany', { count: rules.max_count }));
    setProblems(found);
    const items = accepted.slice(0, room).map((file) => ({ id: newFileId(), file, source, status: 'ready', progress: 0, error: null }));
    if (items.length === 0) return;
    setPending((list) => [...list, ...items]);
    // One at a time: a failed photo is retried on its own and the server count stays right.
    for (const item of items) await send(item);
  }

  const pick = (ref) => (e) => {
    addFiles(e.target.files, ref === cameraRef ? 'camera' : 'gallery');
    e.target.value = '';
  };

  function deletePhoto(photo) {
    setRemoveError(null);
    remove.mutate(
      { id: listingId, photoId: photo.id },
      { onSuccess: () => onRemoved(photo.id), onError: (err) => setRemoveError(getErrorMessage(err, t)) },
    );
  }

  function move(from, to) {
    if (!onReordered || to < 0 || to >= photos.length || from === to) return;
    const before = photos;
    const next = [...photos];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setRemoveError(null);
    // The one optimistic change allowed: show the new order now, put the old one back if the server refuses.
    onReordered(next);
    reorder.mutate(
      { id: listingId, photoIds: next.map((p) => p.id) },
      {
        onError: (err) => {
          onReordered(before);
          setRemoveError(getErrorMessage(err, t));
        },
      },
    );
  }

  function runPhotoAction(mutation, photo) {
    setRemoveError(null);
    setWorking(photo.id);
    mutation.mutate(
      { id: listingId, photoId: photo.id },
      {
        onSuccess: (saved) => onChanged?.({ ...photo, ...saved }),
        onError: (err) => setRemoveError(getErrorMessage(err, t)),
        onSettled: () => setWorking(null),
      },
    );
  }

  const accept = rules.allowed_types.join(',');
  const typeNames = rules.allowed_types.map((type) => type.replace('image/', '').toUpperCase()).join(', ');
  const busy = pending.some((item) => item.status === 'uploading');

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        {t('listingPhotos.rules', { types: typeNames, max: formatFileSize(rules.max_bytes), count: rules.max_count })}
      </p>
      <div className="flex flex-wrap gap-2">
        <input ref={cameraRef} type="file" className="sr-only" accept={accept} capture="environment" data-testid="photo-camera" onChange={pick(cameraRef)} />
        <input ref={galleryRef} type="file" className="sr-only" accept={accept} multiple data-testid="photo-gallery" onChange={pick(galleryRef)} />
        <Button type="button" variant="outline" className="h-11" disabled={disabled || full} onClick={() => cameraRef.current?.click()}>
          <Camera className="size-5" aria-hidden="true" />
          {t('listingPhotos.camera')}
        </Button>
        <Button type="button" variant="outline" className="h-11" disabled={disabled || full} onClick={() => galleryRef.current?.click()}>
          <Images className="size-5" aria-hidden="true" />
          {t('listingPhotos.gallery')}
        </Button>
      </div>
      {full && <p className="text-sm text-muted-foreground">{t('listingPhotos.full', { count: rules.max_count })}</p>}

      {problems.length > 0 && (
        <ul role="alert" className="space-y-1">
          {problems.map((text) => (
            <li key={text} className="flex items-start gap-1.5 text-sm text-destructive-text">
              <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              {text}
            </li>
          ))}
        </ul>
      )}

      {(photos.length > 0 || pending.length > 0) && (
        <ul className="grid gap-3 sm:grid-cols-2">
          {photos.map((photo, index) => (
            <li
              key={photo.id}
              className={`space-y-2 rounded-lg border p-3 ${dragId === photo.id ? 'opacity-50' : ''}`}
              draggable={canReorder && !disabled}
              data-testid={`photo-${photo.id}`}
              onDragStart={() => setDragId(photo.id)}
              onDragEnd={() => setDragId(null)}
              onDragOver={(e) => canReorder && dragId && e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = photos.findIndex((p) => p.id === dragId);
                setDragId(null);
                if (from >= 0) move(from, index);
              }}
            >
              <img src={photo.url} alt={t('listingPhotos.alt')} className="aspect-4/3 w-full rounded-md object-cover" />
              <div className="flex items-center justify-between gap-2">
                <div className="space-y-1">
                  {photo.ai_result && <StatusBadge kind="aiCheck" value={photo.ai_result} />}
                  <p className="text-xs text-muted-foreground">{t('listingPhotos.automated')}</p>
                </div>
                {canReorder && !disabled && (
                  <div className="flex items-center">
                    <GripVertical className="hidden size-5 text-muted-foreground md:block" aria-hidden="true" />
                    <Button type="button" variant="ghost" size="icon" className="size-11" disabled={index === 0 || reorder.isPending} aria-label={t('listingPhotos.moveEarlier', { position: index + 1 })} onClick={() => move(index, index - 1)}>
                      <ArrowUp className="size-5" aria-hidden="true" />
                    </Button>
                    <Button type="button" variant="ghost" size="icon" className="size-11" disabled={index === photos.length - 1 || reorder.isPending} aria-label={t('listingPhotos.moveLater', { position: index + 1 })} onClick={() => move(index, index + 1)}>
                      <ArrowDown className="size-5" aria-hidden="true" />
                    </Button>
                  </div>
                )}
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-11"
                  disabled={disabled || remove.isPending || busy}
                  aria-label={t('listingPhotos.remove')}
                  onClick={() => deletePhoto(photo)}
                >
                  <Trash2 className="size-5" aria-hidden="true" />
                </Button>
              </div>
              {photo.ai_result && photo.ai_result !== 'match' && photo.ai_result !== 'pending' && (
                <p className="text-sm text-muted-foreground">{t('listingPhotos.flaggedNote')}</p>
              )}
              {photo.ai_result === 'failed' && (
                <Button type="button" variant="outline" className="h-11 w-full" disabled={disabled || working === photo.id} onClick={() => runPhotoAction(recheck, photo)}>
                  <ScanSearch className="size-5" aria-hidden="true" />
                  {working === photo.id && recheck.isPending ? t('listingPhotos.rechecking') : t('listingPhotos.recheck')}
                </Button>
              )}
              {['mismatch', 'uncertain'].includes(photo.ai_result) &&
                (photo.farmer_sent_to_review ? (
                  <p className="text-sm text-muted-foreground">{t('listingPhotos.sentToReview')}</p>
                ) : (
                  <Button type="button" variant="outline" className="h-11 w-full" disabled={disabled || working === photo.id} onClick={() => runPhotoAction(sendToReview, photo)}>
                    <Send className="size-5" aria-hidden="true" />
                    {t('listingPhotos.sendToReview')}
                  </Button>
                ))}
            </li>
          ))}
          {pending.map((item) => (
            <li key={item.id} className="space-y-2 rounded-lg border p-3">
              <div className="flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{item.file.name}</p>
                  <p className="text-sm text-muted-foreground">{formatFileSize(item.file.size)}</p>
                </div>
                {item.status === 'error' && (
                  <>
                    {!item.final && (
                      <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-11"
                        disabled={disabled || busy}
                        aria-label={t('fileUploader.retry', { name: item.file.name })}
                        onClick={() => send(item)}
                      >
                        <RotateCw className="size-5" aria-hidden="true" />
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-11"
                      aria-label={t('fileUploader.remove', { name: item.file.name })}
                      onClick={() => setPending((list) => list.filter((x) => x.id !== item.id))}
                    >
                      <Trash2 className="size-5" aria-hidden="true" />
                    </Button>
                  </>
                )}
              </div>
              {item.status === 'uploading' && (
                <div className="flex items-center gap-2">
                  <Progress value={item.progress} aria-label={t('fileUploader.uploading', { name: item.file.name })} />
                  <span className="w-10 text-end text-sm tabular-nums">{item.progress}%</span>
                </div>
              )}
              {item.status === 'ready' && <p className="text-sm text-muted-foreground">{t('listingPhotos.waiting')}</p>}
              {item.status === 'error' && item.error && (
                <p role="alert" className="flex items-start gap-1.5 text-sm text-destructive-text">
                  <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                  {item.error}
                </p>
              )}
            </li>
          ))}
        </ul>
      )}
      {removeError && (
        <p role="alert" className="text-sm text-destructive-text">
          {removeError}
        </p>
      )}
    </div>
  );
}
