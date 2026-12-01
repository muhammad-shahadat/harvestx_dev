// A farmer's photos and submission. Every query filters through the listing's farmer_id (FR-8e).

const PHOTO_COLUMNS = `ph.id, ph.storage_key, ph.width, ph.height, ph.capture_source,
         ph.captured_at, ph.ai_result, ph.ai_checked_at, ph.ai_crop_name_checked,
         ph.farmer_sent_to_review, ph.admin_image_decision`;

export const findPhotoById = async (client, farmerId, listingId, photoId) => {
  const { rows } = await client.query(
    `SELECT ${PHOTO_COLUMNS}
       FROM listing_photos ph
       JOIN listings l ON l.id = ph.listing_id
      WHERE l.id = $1 AND l.farmer_id = $2 AND ph.id = $3`,
    [listingId, farmerId, photoId],
  );
  return rows[0] ?? null;
};

export const insertListingPhoto = async (client, farmerId, listingId, photo) => {
  const { rows } = await client.query(
    `INSERT INTO listing_photos (listing_id, storage_key, width, height, byte_size,
                                 capture_source, captured_at, gps_lat, gps_lng)
     SELECT l.id, $3, $4, $5, $6, $7, $8, $9, $10
       FROM listings l
      WHERE l.id = $1 AND l.farmer_id = $2
     RETURNING id`,
    [
      listingId,
      farmerId,
      photo.storageKey,
      photo.width,
      photo.height,
      photo.byteSize,
      photo.captureSource,
      photo.capturedAt,
      photo.gpsLat,
      photo.gpsLng,
    ],
  );
  return rows[0].id;
};

// The caller holds the listing lock, so the next position is free.
export const appendRevisionPhoto = async (client, farmerId, revisionId, photoId) => {
  await client.query(
    `INSERT INTO revision_photos (revision_id, photo_id, position)
     SELECT r.id, $3,
            coalesce((SELECT max(position) FROM revision_photos WHERE revision_id = r.id), 0) + 1
       FROM listing_revisions r
       JOIN listings l ON l.id = r.listing_id
      WHERE r.id = $1 AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId, photoId],
  );
};

// Positions are unique and checked row by row, so reordering rewrites the whole list.
export const replaceRevisionPhotos = async (client, farmerId, revisionId, photoIds) => {
  await client.query(
    `DELETE FROM revision_photos rp
      USING listing_revisions r, listings l
      WHERE rp.revision_id = $1 AND r.id = rp.revision_id AND l.id = r.listing_id
        AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId],
  );
  await client.query(
    `INSERT INTO revision_photos (revision_id, photo_id, position)
     SELECT r.id, ph.id, item.position
       FROM listing_revisions r
       JOIN listings l ON l.id = r.listing_id
      CROSS JOIN unnest($3::uuid[]) WITH ORDINALITY AS item(photo_id, position)
       JOIN listing_photos ph ON ph.id = item.photo_id AND ph.listing_id = l.id
      WHERE r.id = $1 AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId, photoIds],
  );
};

export const updatePhotoCheck = async (client, farmerId, photoId, { result, cropName, raw }) => {
  await client.query(
    `UPDATE listing_photos ph
        SET ai_result = $3, ai_checked_at = now(), ai_crop_name_checked = $4, ai_raw = $5
       FROM listings l
      WHERE ph.id = $1 AND l.id = ph.listing_id AND l.farmer_id = $2`,
    [photoId, farmerId, result, cropName, raw === null ? null : JSON.stringify(raw)],
  );
};

export const markPhotoSentToReview = async (client, farmerId, photoId) => {
  await client.query(
    `UPDATE listing_photos ph
        SET farmer_sent_to_review = true
       FROM listings l
      WHERE ph.id = $1 AND l.id = ph.listing_id AND l.farmer_id = $2`,
    [photoId, farmerId],
  );
};

// What the reviewer is told about revision `r` (FR-11f). A check that never finished counts as
// failed; a match against another crop name is not a match.
const AI_SUMMARY = `(SELECT CASE
              WHEN bool_or(ph.ai_result IN ('pending', 'failed')) THEN 'check_failed'
              WHEN bool_or(ph.ai_result <> 'match'
                           OR ph.ai_crop_name_checked IS DISTINCT FROM c.name_en) THEN 'flagged'
              ELSE 'ok'
            END
       FROM revision_photos rp
       JOIN listing_photos ph ON ph.id = rp.photo_id
       JOIN crops c ON c.id = r.crop_id
      WHERE rp.revision_id = r.id)`;

// A check that finishes after submission still reaches the reviewer.
export const refreshPendingAiSummary = async (client, farmerId, photoId) => {
  await client.query(
    `UPDATE listing_revisions r
        SET ai_check_summary = ${AI_SUMMARY}
       FROM listings l
      WHERE l.id = r.listing_id AND l.farmer_id = $2 AND r.status = 'pending'
        AND EXISTS (SELECT 1 FROM revision_photos x WHERE x.revision_id = r.id AND x.photo_id = $1)`,
    [photoId, farmerId],
  );
};

export const submitRevision = async (client, farmerId, revisionId) => {
  await client.query(
    `UPDATE listing_revisions r
        SET status = 'pending', submitted_at = now(), ai_check_summary = ${AI_SUMMARY}
       FROM listings l
      WHERE r.id = $1 AND l.id = r.listing_id AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId],
  );
};

// A live or paused listing keeps its status: the approved version stays as it is (FR-12b).
export const setPendingRevision = async (client, farmerId, listingId, revisionId) => {
  await client.query(
    `UPDATE listings
        SET pending_revision_id = $3,
            status = CASE WHEN status IN ('live', 'paused') THEN status
                          ELSE 'pending_approval' END
      WHERE id = $1 AND farmer_id = $2`,
    [listingId, farmerId, revisionId],
  );
};
