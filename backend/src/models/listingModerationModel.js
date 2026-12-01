// Staff access to other users' listings: no owner filter. Only routes behind
// requirePermission('listing_moderation') may call these.

// $1 status, $2 has a pending revision.
const LIST_FILTER = `($1::listing_status IS NULL OR l.status = $1)
        AND ($2::boolean IS NULL OR (l.pending_revision_id IS NOT NULL) = $2)`;

export const countModerationListings = async (client, { status, hasPending }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM listings l WHERE ${LIST_FILTER}`,
    [status, hasPending],
  );
  return rows[0].total;
};

// Oldest submission first, so the queue is worked in order.
export const findModerationListings = async (client, { status, hasPending }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT l.id, l.farmer_id, l.status, l.live_revision_id, l.pending_revision_id,
            r.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en, r.variety,
            r.status AS revision_status, r.submitted_at, r.ai_check_summary,
            l.created_at, l.updated_at
       FROM listings l
       JOIN LATERAL (
              SELECT crop_id, variety, status, submitted_at, ai_check_summary
                FROM listing_revisions
               WHERE listing_id = l.id
               ORDER BY revision_no DESC
               LIMIT 1
            ) r ON true
       JOIN crops c ON c.id = r.crop_id
      WHERE ${LIST_FILTER}
      ORDER BY CASE WHEN l.pending_revision_id IS NOT NULL THEN r.submitted_at END NULLS LAST,
               l.updated_at DESC, l.id
      LIMIT $3 OFFSET $4`,
    [status, hasPending, limit, offset],
  );
  return rows;
};

export const findModerationListing = async (client, listingId) => {
  const { rows } = await client.query(
    `SELECT l.id, l.farmer_id, l.status, l.unit_id, un.code AS unit_code, l.available_quantity,
            l.min_purchase_quantity, l.availability_date, l.asking_price, l.farmer_grade,
            l.admin_note, l.live_revision_id, l.pending_revision_id, l.published_at,
            l.created_at, l.updated_at
       FROM listings l
       JOIN units un ON un.id = l.unit_id
      WHERE l.id = $1`,
    [listingId],
  );
  return rows[0] ?? null;
};

const SELECT_REVISION = `
  SELECT r.id, r.revision_no, r.status, r.crop_id, c.name_bn AS crop_name_bn,
         c.name_en AS crop_name_en, r.variety, r.description, r.district_id,
         d.name_bn AS district_name_bn, d.name_en AS district_name_en, r.upazila_id,
         u.name_bn AS upazila_name_bn, u.name_en AS upazila_name_en, r.pickup_area,
         r.submitted_at, r.reviewed_by, r.reviewed_at, r.review_reason, r.ai_check_summary,
         r.created_at, r.updated_at,
         coalesce(
           (SELECT json_agg(json_build_object('packaging_type', p.packaging_type,
                                              'weight_kg', p.weight_kg::text) ORDER BY p.id)
              FROM revision_packaging p
             WHERE p.revision_id = r.id),
           '[]'::json
         ) AS packaging,
         coalesce(
           (SELECT json_agg(json_build_object(
                     'id', ph.id, 'position', rp.position, 'storage_key', ph.storage_key,
                     'width', ph.width, 'height', ph.height,
                     'capture_source', ph.capture_source, 'captured_at', ph.captured_at,
                     'gps_lat', ph.gps_lat::text, 'gps_lng', ph.gps_lng::text,
                     'gps_missing', ph.gps_lat IS NULL, 'ai_result', ph.ai_result,
                     'ai_checked_at', ph.ai_checked_at,
                     'ai_crop_name_checked', ph.ai_crop_name_checked,
                     'farmer_sent_to_review', ph.farmer_sent_to_review,
                     'admin_image_decision', ph.admin_image_decision) ORDER BY rp.position)
              FROM revision_photos rp
              JOIN listing_photos ph ON ph.id = rp.photo_id
             WHERE rp.revision_id = r.id),
           '[]'::json
         ) AS photos
    FROM listing_revisions r
    JOIN crops c     ON c.id = r.crop_id
    JOIN districts d ON d.id = r.district_id
    JOIN upazilas u  ON u.id = r.upazila_id`;

export const findModerationRevision = async (client, revisionId) => {
  const { rows } = await client.query(`${SELECT_REVISION} WHERE r.id = $1`, [revisionId]);
  return rows[0] ?? null;
};

export const findLatestModerationRevision = async (client, listingId) => {
  const { rows } = await client.query(
    `${SELECT_REVISION} WHERE r.listing_id = $1 ORDER BY r.revision_no DESC LIMIT 1`,
    [listingId],
  );
  return rows[0] ?? null;
};

// Every decision on a listing queues on its row, behind or ahead of the farmer's own changes.
export const lockListingForReview = async (client, listingId) => {
  const { rows } = await client.query(
    `SELECT id, farmer_id, status, live_revision_id, pending_revision_id
       FROM listings
      WHERE id = $1
        FOR UPDATE`,
    [listingId],
  );
  return rows[0] ?? null;
};

// Read again after the listing is locked: the status may have changed while waiting.
export const findRevisionForReview = async (client, revisionId) => {
  const { rows } = await client.query(
    'SELECT id, listing_id, status FROM listing_revisions WHERE id = $1',
    [revisionId],
  );
  return rows[0] ?? null;
};

export const decideRevision = async (client, revisionId, { status, reviewerId, reason }) => {
  await client.query(
    `UPDATE listing_revisions
        SET status = $2, reviewed_by = $3, reviewed_at = now(), review_reason = $4
      WHERE id = $1 AND status IN ('draft', 'pending', 'approved')`,
    [revisionId, status, reviewerId, reason],
  );
};

export const supersedeRevision = async (client, revisionId) => {
  await client.query(`UPDATE listing_revisions SET status = 'superseded' WHERE id = $1`, [
    revisionId,
  ]);
};

// FR-12b: the approved content becomes what buyers see. A paused listing stays paused (FR-8c).
export const publishRevision = async (client, listingId, revisionId) => {
  const { rows } = await client.query(
    `UPDATE listings l
        SET live_revision_id = r.id, pending_revision_id = NULL, crop_id = r.crop_id,
            district_id = r.district_id, upazila_id = r.upazila_id, admin_note = NULL,
            status = CASE WHEN l.status = 'paused' THEN 'paused'::listing_status
                          ELSE 'live'::listing_status END,
            published_at = coalesce(l.published_at, now())
       FROM listing_revisions r
      WHERE l.id = $1 AND r.id = $2 AND r.listing_id = l.id AND l.pending_revision_id = r.id
     RETURNING l.status`,
    [listingId, revisionId],
  );
  return rows[0].status;
};

// Only a listing still waiting for its first approval takes the outcome as its status; a live or
// paused one keeps its status and its approved version (FR-12b).
export const returnPendingListing = async (client, listingId, status) => {
  const { rows } = await client.query(
    `UPDATE listings
        SET pending_revision_id = NULL,
            status = CASE WHEN status = 'pending_approval' THEN $2::listing_status
                          ELSE status END
      WHERE id = $1
     RETURNING status`,
    [listingId, status],
  );
  return rows[0].status;
};

export const rejectListing = async (client, listingId, reason) => {
  await client.query(
    `UPDATE listings
        SET status = 'rejected', live_revision_id = NULL, pending_revision_id = NULL,
            admin_note = $2
      WHERE id = $1`,
    [listingId, reason],
  );
};

// FR-36d. `removed` also serves as "hide" (API_PLAN decision 8).
export const removeListing = async (client, listingId, reason) => {
  await client.query(
    `UPDATE listings
        SET status = 'removed', pending_revision_id = NULL, admin_note = $2
      WHERE id = $1`,
    [listingId, reason],
  );
  await client.query(
    `UPDATE listing_revisions SET status = 'superseded'
      WHERE listing_id = $1 AND status = 'pending'`,
    [listingId],
  );
};

// The versions a photo can still reach buyers through: the live one and the newest one.
const IN_CURRENT_REVISION = (photo, listing) => `(rp.photo_id = ${photo}
          AND (rp.revision_id = ${listing}.live_revision_id
               OR rp.revision_id = (SELECT id FROM listing_revisions
                                     WHERE listing_id = ${listing}.id
                                     ORDER BY revision_no DESC
                                     LIMIT 1)))`;

export const findCurrentRevisionIdsWithPhoto = async (client, listingId, photoId) => {
  const { rows } = await client.query(
    `SELECT rp.revision_id
       FROM listings l
       JOIN revision_photos rp ON ${IN_CURRENT_REVISION('$2', 'l')}
      WHERE l.id = $1`,
    [listingId, photoId],
  );
  return rows.map((row) => row.revision_id);
};

const FLAGGED = `ph.admin_image_decision IS NULL
        AND (ph.ai_result IN ('mismatch', 'uncertain', 'failed') OR ph.farmer_sent_to_review)
        AND l.status NOT IN ('archived', 'removed')
        AND EXISTS (SELECT 1 FROM revision_photos rp
                     WHERE ${IN_CURRENT_REVISION('ph.id', 'l')})`;

export const countFlaggedPhotos = async (client) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM listing_photos ph
       JOIN listings l ON l.id = ph.listing_id
      WHERE ${FLAGGED}`,
  );
  return rows[0].total;
};

export const findFlaggedPhotos = async (client, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ph.id, ph.listing_id, l.farmer_id, l.status AS listing_status, ph.storage_key,
            c.name_bn AS crop_name_bn, c.name_en AS crop_name_en, ph.capture_source,
            ph.captured_at, ph.gps_lat IS NULL AS gps_missing, ph.ai_result, ph.ai_checked_at,
            ph.ai_crop_name_checked, ph.farmer_sent_to_review, ph.uploaded_at
       FROM listing_photos ph
       JOIN listings l ON l.id = ph.listing_id
       JOIN LATERAL (
              SELECT crop_id FROM listing_revisions
               WHERE listing_id = l.id
               ORDER BY revision_no DESC
               LIMIT 1
            ) r ON true
       JOIN crops c ON c.id = r.crop_id
      WHERE ${FLAGGED}
      ORDER BY ph.uploaded_at, ph.id
      LIMIT $1 OFFSET $2`,
    [limit, offset],
  );
  return rows;
};

export const findPhotoForDecision = async (client, photoId) => {
  const { rows } = await client.query(
    `SELECT id, listing_id, ai_result, admin_image_decision
       FROM listing_photos
      WHERE id = $1`,
    [photoId],
  );
  return rows[0] ?? null;
};

export const setPhotoDecision = async (client, photoId, decision) => {
  await client.query(
    `UPDATE listing_photos SET admin_image_decision = $2
      WHERE id = $1 AND admin_image_decision IS NULL`,
    [photoId, decision],
  );
};
