import { query } from './auth.js';
import { as, createFarmerProfile } from './data.js';
import { createAccount } from './staff.js';

// Seed rows, so listings that have to stay (see listingStock.test.js) never pin a test crop.
export const seedIds = async () => {
  const [row] = await query(
    `SELECT (SELECT id FROM crops WHERE is_active ORDER BY id LIMIT 1) AS crop_id,
            (SELECT id FROM crops WHERE is_active ORDER BY id OFFSET 1 LIMIT 1) AS other_crop_id,
            (SELECT id FROM units WHERE code = 'kg') AS unit_id,
            (SELECT id FROM units WHERE code = 'maund') AS other_unit_id`,
  );
  return row;
};

// Leave `cleanup` out for a farmer whose rows must stay.
export const createFarmer = async (upazila, { cleanup, status } = {}) => {
  const user = await createAccount({ cleanup, role: 'farmer', status });
  await createFarmerProfile(cleanup ?? { track: () => {} }, user.id, upazila);
  return user;
};

export const listingBody = (ids, upazila, overrides = {}) => ({
  crop_id: ids.crop_id,
  unit_id: ids.unit_id,
  district_id: upazila.district_id,
  upazila_id: upazila.id,
  available_quantity: '100',
  min_purchase_quantity: '10',
  availability_date: '2027-01-15',
  ...overrides,
});

export const createListing = async (farmer, body) => {
  const res = await as(farmer, 'post', '/listings').send(body);
  if (res.status !== 201) {
    throw new Error(`Listing was not created: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return res.body.payload;
};

// Submitting and approving arrive with step 9, so tests set those states directly.
export const makeLive = async (listingId) => {
  await query(
    `UPDATE listing_revisions SET status = 'approved', submitted_at = now()
      WHERE listing_id = $1 AND status = 'draft'`,
    [listingId],
  );
  await query(
    `UPDATE listings l
        SET status = 'live', live_revision_id = r.id, crop_id = r.crop_id,
            district_id = r.district_id, upazila_id = r.upazila_id, published_at = now()
       FROM listing_revisions r
      WHERE l.id = $1 AND r.listing_id = l.id AND r.status = 'approved'`,
    [listingId],
  );
};

export const makePending = async (listingId) => {
  const [revision] = await query(
    `UPDATE listing_revisions SET status = 'pending', submitted_at = now()
      WHERE listing_id = $1 AND status = 'draft'
      RETURNING id`,
    [listingId],
  );
  await query(
    `UPDATE listings
        SET pending_revision_id = $2,
            status = CASE WHEN status = 'draft' THEN 'pending_approval' ELSE status END
      WHERE id = $1`,
    [listingId, revision.id],
  );
};

export const listingRow = async (listingId) => {
  const [row] = await query(
    `SELECT status, live_revision_id, pending_revision_id, unit_id, available_quantity,
            min_purchase_quantity, availability_date, asking_price, farmer_grade, crop_id
       FROM listings WHERE id = $1`,
    [listingId],
  );
  return row;
};

export const revisionRows = (listingId) =>
  query(
    `SELECT id, revision_no, status, crop_id, variety, description, pickup_area
       FROM listing_revisions WHERE listing_id = $1 ORDER BY revision_no`,
    [listingId],
  );

// Only for farmers whose listings have no stock movements. Run before cleanup.run().
export const removeListings = async (farmerIds) => {
  const mine = 'SELECT id FROM listings WHERE farmer_id = ANY($1::uuid[])';
  await query('DELETE FROM masking_events WHERE user_id = ANY($1::uuid[])', [farmerIds]);
  await query('DELETE FROM notifications WHERE user_id = ANY($1::uuid[])', [farmerIds]);
  await query(
    `UPDATE listings SET status = 'draft', live_revision_id = NULL, pending_revision_id = NULL
      WHERE farmer_id = ANY($1::uuid[])`,
    [farmerIds],
  );
  // Packaging and photo links cascade.
  await query(`DELETE FROM listing_revisions WHERE listing_id IN (${mine})`, [farmerIds]);
  await query(`DELETE FROM listing_photos WHERE listing_id IN (${mine})`, [farmerIds]);
  await query('DELETE FROM listings WHERE farmer_id = ANY($1::uuid[])', [farmerIds]);
};
