// What any logged-in user sees (FR-5c, FR-6, FR-7). These are other users' listings, so there is no
// owner filter: every query starts from live_listings, which is what makes a row public (FR-12d).

// $1 search pattern, $2 district, $3 upazila, $4 crop.
const FILTER = `($1::text IS NULL
           OR c.name_bn ILIKE $1
           OR c.name_en ILIKE $1
           OR EXISTS (SELECT 1 FROM crop_aliases a WHERE a.crop_id = c.id AND a.alias ILIKE $1))
        AND ($2::smallint IS NULL OR l.district_id = $2)
        AND ($3::integer IS NULL OR l.upazila_id = $3)
        AND ($4::integer IS NULL OR l.crop_id = $4)`;

const filterValues = ({ pattern, districtId, upazilaId, cropId }) => [
  pattern,
  districtId,
  upazilaId,
  cropId,
];

const COLUMNS = `l.id, l.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en, l.variety,
         l.district_id, d.name_bn AS district_name_bn, d.name_en AS district_name_en,
         l.upazila_id, u.name_bn AS upazila_name_bn, u.name_en AS upazila_name_en,
         l.unit_id, un.code AS unit_code, un.name_bn AS unit_name_bn, un.name_en AS unit_name_en,
         l.available_quantity, l.min_purchase_quantity, l.availability_date, l.asking_price,
         l.farmer_grade, l.published_at`;

const JOINS = `FROM live_listings l
       JOIN crops c     ON c.id = l.crop_id
       JOIN districts d ON d.id = l.district_id
       JOIN upazilas u  ON u.id = l.upazila_id
       JOIN units un    ON un.id = l.unit_id`;

export const countLiveListings = async (client, filter) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM live_listings l
       JOIN crops c ON c.id = l.crop_id
      WHERE ${FILTER}`,
    filterValues(filter),
  );
  return rows[0].total;
};

export const findLiveListings = async (client, filter, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS},
            (SELECT ph.storage_key
               FROM revision_photos rp
               JOIN listing_photos ph ON ph.id = rp.photo_id
              WHERE rp.revision_id = l.live_revision_id
              ORDER BY rp.position
              LIMIT 1) AS cover_storage_key
       ${JOINS}
      WHERE ${FILTER}
      ORDER BY l.published_at DESC, l.id
      LIMIT $5 OFFSET $6`,
    [...filterValues(filter), limit, offset],
  );
  return rows;
};

// The trade terms of a live listing, for starting a chat and prefilling an order (FR-13a, FR-13g).
export const findLiveListingTerms = async (client, listingId) => {
  const { rows } = await client.query(
    `SELECT l.id, l.farmer_id, l.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
            l.unit_id, un.code AS unit_code, un.name_bn AS unit_name_bn, un.name_en AS unit_name_en,
            l.asking_price, l.available_quantity, l.min_purchase_quantity, l.availability_date
       FROM live_listings l
       JOIN crops c  ON c.id = l.crop_id
       JOIN units un ON un.id = l.unit_id
      WHERE l.id = $1`,
    [listingId],
  );
  return rows[0] ?? null;
};

// Everything an order copies from a live listing (FR-21a), in one statement so the copy is
// consistent: terms, live revision content, packaging, cover photo and the unit's kg factor.
export const findLiveListingForOrder = async (client, listingId) => {
  const { rows } = await client.query(
    `SELECT l.id, l.farmer_id, l.crop_id, c.name_bn AS crop_name_bn, c.name_en AS crop_name_en,
            l.variety, l.description, l.farmer_grade, l.district_id, l.upazila_id,
            d.name_bn AS district_name_bn, d.name_en AS district_name_en,
            u.name_bn AS upazila_name_bn, u.name_en AS upazila_name_en,
            l.unit_id, un.code AS unit_code, un.kg_equivalent AS unit_kg_equivalent,
            l.available_quantity, l.min_purchase_quantity, l.availability_date, l.asking_price,
            (SELECT jsonb_agg(jsonb_build_object('packaging_type', k.packaging_type,
                                                 'weight_kg', k.weight_kg::text) ORDER BY k.id)
               FROM revision_packaging k
              WHERE k.revision_id = l.live_revision_id) AS packaging,
            (SELECT ph.storage_key
               FROM revision_photos rp
               JOIN listing_photos ph ON ph.id = rp.photo_id
              WHERE rp.revision_id = l.live_revision_id
              ORDER BY rp.position
              LIMIT 1) AS cover_storage_key
       ${JOINS}
      WHERE l.id = $1`,
    [listingId],
  );
  return rows[0] ?? null;
};

// Only public columns of the farmer: no email or mobile number (FR-1f, FR-7d). Photo capture data,
// GPS included, stays with the farmer and staff.
export const findLiveListingById = async (client, listingId) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS}, l.description, l.pickup_area,
            p.id AS farmer_id, p.full_name AS farmer_name,
            (p.is_verified_farmer AND p.role = 'farmer') AS farmer_verified,
            fd.name_bn AS farmer_district_name_bn, fd.name_en AS farmer_district_name_en,
            fu.name_bn AS farmer_upazila_name_bn, fu.name_en AS farmer_upazila_name_en,
            coalesce(
              (SELECT json_agg(json_build_object('packaging_type', k.packaging_type,
                                                 'weight_kg', k.weight_kg::text) ORDER BY k.id)
                 FROM revision_packaging k
                WHERE k.revision_id = l.live_revision_id),
              '[]'::json
            ) AS packaging,
            coalesce(
              (SELECT json_agg(json_build_object(
                        'id', ph.id, 'position', rp.position, 'storage_key', ph.storage_key,
                        'width', ph.width, 'height', ph.height) ORDER BY rp.position)
                 FROM revision_photos rp
                 JOIN listing_photos ph ON ph.id = rp.photo_id
                WHERE rp.revision_id = l.live_revision_id),
              '[]'::json
            ) AS photos
       ${JOINS}
       JOIN user_public_profiles p ON p.id = l.farmer_id
       LEFT JOIN districts fd ON fd.id = p.farmer_district_id
       LEFT JOIN upazilas fu  ON fu.id = p.farmer_upazila_id
      WHERE l.id = $1`,
    [listingId],
  );
  return rows[0] ?? null;
};
