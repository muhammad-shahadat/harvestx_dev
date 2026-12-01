// How a listing photo is shown to its farmer and to staff.
import { publicImageUrl } from './uploadService.js';

// Times read through json_agg come with an offset; the API sends Z.
const instant = (value) => (value ? new Date(value).toISOString() : value);

// The storage key stays on the server. FR-11e: the check result is labelled as automated.
export const presentPhoto = ({ storage_key: storageKey, ...photo }) => ({
  ...photo,
  url: publicImageUrl(storageKey),
  captured_at: instant(photo.captured_at),
  ai_checked_at: instant(photo.ai_checked_at),
  ai_check_automated: true,
});

export const presentRevision = (revision) =>
  revision && { ...revision, photos: revision.photos.map(presentPhoto) };
