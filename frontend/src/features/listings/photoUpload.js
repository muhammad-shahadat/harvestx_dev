import imageCompression from 'browser-image-compression';
import { checkFile } from '@/lib/files';

/** Type check for one picked file against the server's rules. Returns null or 'type'. */
export const checkPhotoType = (file, rules) => (checkFile(file, { accept: rules.allowed_types, maxBytes: Infinity }) ? 'type' : null);

/**
 * Shrinks a photo under the server limit. `preserveExif` keeps the capture time and position inside the file.
 * Returns the file to send; the caller still checks its size, because a photo that cannot get small enough is refused.
 */
export async function compressPhoto(file, rules, onProgress) {
  if (file.size <= rules.max_bytes * 0.5) return file;
  const compressed = await imageCompression(file, {
    maxSizeMB: (rules.max_bytes / (1024 * 1024)) * 0.9,
    maxWidthOrHeight: 2048,
    useWebWorker: true,
    preserveExif: true,
    onProgress,
  });
  // The library may hand back a Blob: keep the name and type.
  return compressed instanceof File ? compressed : new File([compressed], file.name, { type: compressed.type || file.type });
}

/** Best-effort position for a photo taken now. Never blocks the upload; no answer in 4 seconds means none. */
export function currentPosition() {
  if (typeof navigator === 'undefined' || !navigator.geolocation) return Promise.resolve(null);
  return new Promise((resolve) => {
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) }),
      () => resolve(null),
      { timeout: 4000, maximumAge: 60_000 },
    );
  });
}

/** The multipart body of one photo. `capture_source` is 'camera' or 'gallery'. */
export function buildPhotoFormData(file, { source, capturedAt, position }) {
  const form = new FormData();
  form.append('photo', file);
  form.append('capture_source', source);
  form.append('captured_at', capturedAt);
  if (position) {
    form.append('gps_lat', position.lat);
    form.append('gps_lng', position.lng);
  }
  return form;
}
