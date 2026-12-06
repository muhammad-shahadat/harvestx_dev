// Every query filters by the owning farmer (FR-8e); revisions and their children filter through
// the listing.

const SELECT_LISTING = `
  SELECT l.id, l.status, l.unit_id, un.code AS unit_code, un.name_bn AS unit_name_bn,
         un.name_en AS unit_name_en, l.available_quantity, l.min_purchase_quantity,
         l.availability_date, l.asking_price, l.farmer_grade,
         l.available_quantity = 0 AS out_of_stock, l.admin_note, l.live_revision_id,
         l.pending_revision_id, l.published_at, l.created_at, l.updated_at
    FROM listings l
    JOIN units un ON un.id = l.unit_id`;

export const findListingById = async (client, farmerId, listingId) => {
  const { rows } = await client.query(`${SELECT_LISTING} WHERE l.id = $1 AND l.farmer_id = $2`, [
    listingId,
    farmerId,
  ]);
  return rows[0] ?? null;
};

export const countListings = async (client, farmerId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM listings WHERE farmer_id = $1',
    [farmerId],
  );
  return rows[0].total;
};

// A draft has no crop on `listings` yet, so the name comes from the live revision, else the newest.
export const findListings = async (client, farmerId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT l.id, l.status, r.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
            r.variety, r.status AS revision_status, l.unit_id, un.code AS unit_code,
            l.available_quantity, l.min_purchase_quantity, l.availability_date, l.asking_price,
            l.farmer_grade, l.available_quantity = 0 AS out_of_stock, l.created_at, l.updated_at
       FROM listings l
       JOIN units un ON un.id = l.unit_id
       JOIN LATERAL (
              SELECT crop_id, variety, status
                FROM listing_revisions
               WHERE listing_id = l.id
               ORDER BY (id = l.live_revision_id) IS TRUE DESC, revision_no DESC
               LIMIT 1
            ) r ON true
       JOIN crops c ON c.id = r.crop_id
      WHERE l.farmer_id = $1
      ORDER BY l.created_at DESC, l.id
      LIMIT $2 OFFSET $3`,
    [farmerId, limit, offset],
  );
  return rows;
};

export const lockListingById = async (client, farmerId, listingId) => {
  const { rows } = await client.query(
    `SELECT id, status, unit_id, live_revision_id, pending_revision_id
       FROM listings
      WHERE id = $1 AND farmer_id = $2
        FOR UPDATE`,
    [listingId, farmerId],
  );
  return rows[0] ?? null;
};

// FR-41c, FR-19b: what a demand offer may link. Approved means an approved version stands behind
// the listing; a paused one still counts, a rejected or removed one does not.
export const findLinkableListing = async (client, farmerId, listingId) => {
  const { rows } = await client.query(
    `SELECT id, crop_id,
            (live_revision_id IS NOT NULL AND status IN ('live', 'paused')) AS is_approved
       FROM listings
      WHERE id = $1 AND farmer_id = $2`,
    [listingId, farmerId],
  );
  return rows[0] ?? null;
};

export const insertListing = async (client, farmerId, listing) => {
  const { rows } = await client.query(
    `INSERT INTO listings (farmer_id, unit_id, available_quantity, min_purchase_quantity,
                           availability_date, asking_price, farmer_grade)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING id`,
    [
      farmerId,
      listing.unit_id,
      listing.available_quantity,
      listing.min_purchase_quantity,
      listing.availability_date,
      listing.asking_price,
      listing.farmer_grade,
    ],
  );
  return rows[0].id;
};

// Column names come from these lists, never from the request.
const LISTING_COLUMNS = [
  'unit_id',
  'available_quantity',
  'min_purchase_quantity',
  'availability_date',
  'asking_price',
  'farmer_grade',
];
const REVISION_COLUMNS = [
  'crop_id',
  'variety',
  'description',
  'district_id',
  'upazila_id',
  'pickup_area',
];

const assignmentsFor = (allowed, changes) => {
  const columns = allowed.filter((column) => changes[column] !== undefined);
  return {
    sql: columns.map((column, index) => `${column} = $${index + 3}`).join(', '),
    values: columns.map((column) => changes[column]),
  };
};

export const updateListing = async (client, farmerId, listingId, changes) => {
  const { sql, values } = assignmentsFor(LISTING_COLUMNS, changes);
  await client.query(`UPDATE listings SET ${sql} WHERE id = $1 AND farmer_id = $2`, [
    listingId,
    farmerId,
    ...values,
  ]);
};

// One conditional statement, so parallel changes can never take stock below zero (FR-20f). The
// upper bound turns a numeric overflow into "no row" instead of an error.
export const adjustListingStock = async (client, farmerId, listingId, delta) => {
  const { rowCount } = await client.query(
    `UPDATE listings
        SET available_quantity = available_quantity + $3::numeric
      WHERE id = $1 AND farmer_id = $2
        AND status NOT IN ('archived', 'removed')
        AND available_quantity + $3::numeric BETWEEN 0 AND 99999999999.999`,
    [listingId, farmerId, delta],
  );
  return rowCount > 0;
};

export const changeListingStatus = async (client, farmerId, listingId, { from, to }) => {
  const { rowCount } = await client.query(
    `UPDATE listings SET status = $3
      WHERE id = $1 AND farmer_id = $2 AND status = $4`,
    [listingId, farmerId, to, from],
  );
  return rowCount > 0;
};

export const archiveListing = async (client, farmerId, listingId) => {
  const { rowCount } = await client.query(
    `UPDATE listings SET status = 'archived', pending_revision_id = NULL
      WHERE id = $1 AND farmer_id = $2 AND status NOT IN ('archived', 'removed')`,
    [listingId, farmerId],
  );
  return rowCount > 0;
};

// A listing that was only waiting for its first approval is a draft again.
export const clearPendingRevision = async (client, farmerId, listingId) => {
  await client.query(
    `UPDATE listings
        SET pending_revision_id = NULL,
            status = CASE WHEN status = 'pending_approval' THEN 'draft' ELSE status END
      WHERE id = $1 AND farmer_id = $2`,
    [listingId, farmerId],
  );
};

export const supersedePendingRevisions = async (client, farmerId, listingId) => {
  const { rowCount } = await client.query(
    `UPDATE listing_revisions r SET status = 'superseded'
       FROM listings l
      WHERE r.listing_id = l.id AND l.id = $1 AND l.farmer_id = $2 AND r.status = 'pending'`,
    [listingId, farmerId],
  );
  return rowCount > 0;
};

const SELECT_REVISION = `
  SELECT r.id, r.revision_no, r.status, r.crop_id, c.name_bn AS crop_name_bn,
         c.name_en AS crop_name_en, r.variety, r.description, r.district_id,
         d.name_bn AS district_name_bn, d.name_en AS district_name_en, r.upazila_id,
         u.name_bn AS upazila_name_bn, u.name_en AS upazila_name_en, r.pickup_area,
         r.submitted_at, r.reviewed_at, r.review_reason, r.ai_check_summary,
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
                     'capture_source', ph.capture_source,
                     'captured_at', ph.captured_at, 'ai_result', ph.ai_result,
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
    JOIN listings l  ON l.id = r.listing_id
    JOIN crops c     ON c.id = r.crop_id
    JOIN districts d ON d.id = r.district_id
    JOIN upazilas u  ON u.id = r.upazila_id
   WHERE l.id = $1 AND l.farmer_id = $2`;

export const findLatestRevision = async (client, farmerId, listingId) => {
  const { rows } = await client.query(`${SELECT_REVISION} ORDER BY r.revision_no DESC LIMIT 1`, [
    listingId,
    farmerId,
  ]);
  return rows[0] ?? null;
};

export const findRevisionById = async (client, farmerId, listingId, revisionId) => {
  const { rows } = await client.query(`${SELECT_REVISION} AND r.id = $3`, [
    listingId,
    farmerId,
    revisionId,
  ]);
  return rows[0] ?? null;
};

export const hasSubmittedRevision = async (client, farmerId, listingId) => {
  const { rowCount } = await client.query(
    `SELECT 1
       FROM listing_revisions r
       JOIN listings l ON l.id = r.listing_id
      WHERE l.id = $1 AND l.farmer_id = $2 AND r.submitted_at IS NOT NULL
      LIMIT 1`,
    [listingId, farmerId],
  );
  return rowCount > 0;
};

// New revisions are always drafts. The caller holds the listing lock, so the number is free.
export const insertRevision = async (client, farmerId, listingId, revision) => {
  const { rows } = await client.query(
    `INSERT INTO listing_revisions (listing_id, revision_no, crop_id, variety, description,
                                    district_id, upazila_id, pickup_area)
     SELECT l.id,
            coalesce((SELECT max(revision_no) FROM listing_revisions WHERE listing_id = l.id), 0) + 1,
            $3, $4, $5, $6, $7, $8
       FROM listings l
      WHERE l.id = $1 AND l.farmer_id = $2
     RETURNING id`,
    [
      listingId,
      farmerId,
      revision.crop_id,
      revision.variety,
      revision.description,
      revision.district_id,
      revision.upazila_id,
      revision.pickup_area,
    ],
  );
  return rows[0].id;
};

export const updateDraftRevision = async (client, farmerId, revisionId, changes) => {
  const { sql, values } = assignmentsFor(REVISION_COLUMNS, changes);
  if (values.length === 0) {
    return;
  }
  await client.query(
    `UPDATE listing_revisions r SET ${sql}
       FROM listings l
      WHERE r.id = $1 AND r.listing_id = l.id AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId, ...values],
  );
};

// The whole list is replaced; revision_packaging is one of the few tables with DELETE.
export const replaceRevisionPackaging = async (client, farmerId, revisionId, packaging) => {
  await client.query(
    `DELETE FROM revision_packaging p
      USING listing_revisions r, listings l
      WHERE p.revision_id = $1 AND r.id = p.revision_id AND l.id = r.listing_id
        AND l.farmer_id = $2 AND r.status = 'draft'`,
    [revisionId, farmerId],
  );
  await client.query(
    `INSERT INTO revision_packaging (revision_id, packaging_type, weight_kg)
     SELECT r.id, item.packaging_type, item.weight_kg
       FROM listing_revisions r
       JOIN listings l ON l.id = r.listing_id
      CROSS JOIN unnest($3::text[], $4::numeric[]) WITH ORDINALITY
              AS item(packaging_type, weight_kg, position)
      WHERE r.id = $1 AND l.farmer_id = $2 AND r.status = 'draft'
      ORDER BY item.position`,
    [
      revisionId,
      farmerId,
      packaging.map((item) => item.packaging_type),
      packaging.map((item) => item.weight_kg),
    ],
  );
};

// Packaging and photo links carry over to a new draft; unchanged photos are reused.
export const copyRevisionChildren = async (client, farmerId, fromRevisionId, toRevisionId) => {
  await client.query(
    `INSERT INTO revision_packaging (revision_id, packaging_type, weight_kg)
     SELECT $3, p.packaging_type, p.weight_kg
       FROM revision_packaging p
       JOIN listing_revisions r ON r.id = p.revision_id
       JOIN listings l ON l.id = r.listing_id
      WHERE p.revision_id = $1 AND l.farmer_id = $2
      ORDER BY p.id`,
    [fromRevisionId, farmerId, toRevisionId],
  );
  await client.query(
    `INSERT INTO revision_photos (revision_id, photo_id, position)
     SELECT $3, rp.photo_id, rp.position
       FROM revision_photos rp
       JOIN listing_revisions r ON r.id = rp.revision_id
       JOIN listings l ON l.id = r.listing_id
      WHERE rp.revision_id = $1 AND l.farmer_id = $2`,
    [fromRevisionId, farmerId, toRevisionId],
  );
};
