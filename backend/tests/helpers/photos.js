// Importing uploads.js also installs the stub image store.
import { query } from './auth.js';
import { as } from './data.js';
import { png } from './uploads.js';

// Pass `file: null` to send no file at all.
export const uploadPhoto = (
  farmer,
  listingId,
  { file = png(), fields = { capture_source: 'camera' }, fileField = 'photo' } = {},
) => {
  const request = as(farmer, 'post', `/listings/${listingId}/photos`);
  for (const [name, value] of Object.entries(fields)) {
    request.field(name, value);
  }
  return file === null ? request : request.attach(fileField, file, 'photo.png');
};

export const addPhoto = async (farmer, listingId, options) => {
  const res = await uploadPhoto(farmer, listingId, options);
  if (res.status !== 201) {
    throw new Error(`Photo was not added: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const submitListing = async (farmer, listingId) => {
  const res = await as(farmer, 'post', `/listings/${listingId}/submit`);
  if (res.status !== 200) {
    throw new Error(`Listing was not submitted: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

export const photoRow = async (photoId) => {
  const [row] = await query(
    `SELECT listing_id, storage_key, width, height, byte_size::int AS byte_size, capture_source,
            captured_at, gps_lat, gps_lng, ai_result, ai_checked_at, ai_crop_name_checked,
            farmer_sent_to_review, admin_image_decision
       FROM listing_photos WHERE id = $1`,
    [photoId],
  );
  return row;
};

export const revisionPhotoIds = async (revisionId) => {
  const rows = await query(
    'SELECT photo_id, position FROM revision_photos WHERE revision_id = $1 ORDER BY position',
    [revisionId],
  );
  return rows.map((row) => row.photo_id);
};

export const photoCount = async (listingId) => {
  const [row] = await query(
    'SELECT count(*)::int AS total FROM listing_photos WHERE listing_id = $1',
    [listingId],
  );
  return row.total;
};
