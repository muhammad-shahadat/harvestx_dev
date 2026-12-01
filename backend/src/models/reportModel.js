// FR-15, FR-36c. A report has exactly one target, held in one of five foreign keys.

// Allow-list from target type to column; the type never reaches SQL any other way.
const TARGET_COLUMNS = {
  listing: 'target_listing_id',
  message: 'target_message_id',
  user: 'target_user_id',
  demand_request: 'target_demand_id',
  demand_offer: 'target_offer_id',
};

const TARGET_TYPE = `CASE
           WHEN r.target_listing_id IS NOT NULL THEN 'listing'
           WHEN r.target_message_id IS NOT NULL THEN 'message'
           WHEN r.target_user_id    IS NOT NULL THEN 'user'
           WHEN r.target_demand_id  IS NOT NULL THEN 'demand_request'
           ELSE 'demand_offer' END`;

const TARGET_ID = `coalesce(r.target_listing_id::text, r.target_message_id::text,
                    r.target_user_id::text, r.target_demand_id::text, r.target_offer_id::text)`;

const REPORT_COLUMNS = `r.id, ${TARGET_TYPE} AS target_type, ${TARGET_ID} AS target_id, r.reason,
         r.note, r.status, r.outcome, r.handled_at, r.created_at, r.updated_at`;

// What the reporter can see, per target type. Each returns the target's owner, so the service can
// refuse a report on one's own content. $1 is the reporter, $2 the target.
const VISIBLE_TARGET = {
  // A live listing, or one the reporter has a chat about, or their own.
  listing: `SELECT l.farmer_id AS owner_id
              FROM listings l
             WHERE l.id = $2
               AND (l.farmer_id = $1
                    OR EXISTS (SELECT 1 FROM live_listings ll WHERE ll.id = l.id)
                    OR EXISTS (SELECT 1 FROM conversations c
                                WHERE c.listing_id = l.id AND (c.buyer_id = $1 OR c.farmer_id = $1)))`,
  // Only messages in the reporter's own chats.
  message: `SELECT m.sender_id AS owner_id
              FROM messages m
              JOIN conversations c ON c.id = m.conversation_id
             WHERE m.id = $2 AND (c.buyer_id = $1 OR c.farmer_id = $1)`,
  // Farmers and buyers are visible on listings and requests; anyone else only to a chat partner.
  user: `SELECT u.id AS owner_id
           FROM users u
          WHERE u.id = $2
            AND (u.id = $1
                 OR u.role IN ('farmer', 'buyer')
                 OR EXISTS (SELECT 1 FROM conversations c
                             WHERE (c.buyer_id = $1 AND c.farmer_id = u.id)
                                OR (c.farmer_id = $1 AND c.buyer_id = u.id)))`,
  // Open requests are shown to farmers (FR-41b); the buyer and farmers who offered see it after.
  demand_request: `SELECT d.buyer_id AS owner_id
                     FROM demand_requests d
                    WHERE d.id = $2
                      AND (d.buyer_id = $1
                           OR (d.status = 'open' AND $3::boolean)
                           OR EXISTS (SELECT 1 FROM demand_offers o
                                       WHERE o.demand_id = d.id AND o.farmer_id = $1))`,
  // Offers are hidden from other farmers (FR-41d).
  demand_offer: `SELECT o.farmer_id AS owner_id
                   FROM demand_offers o
                   JOIN demand_requests d ON d.id = o.demand_id
                  WHERE o.id = $2 AND (d.buyer_id = $1 OR o.farmer_id = $1)`,
};

export const findVisibleReportTarget = async (client, reporterId, { type, id, isFarmer }) => {
  const sql = VISIBLE_TARGET[type];
  const values = type === 'demand_request' ? [reporterId, id, isFarmer] : [reporterId, id];
  const { rows } = await client.query(sql, values);
  return rows[0] ?? null;
};

export const insertReport = async (client, reporterId, { type, id, reason, note }) => {
  const column = TARGET_COLUMNS[type];
  const { rows } = await client.query(
    `INSERT INTO reports AS r (reporter_id, ${column}, reason, note)
     VALUES ($1, $2, $3, $4)
     RETURNING ${REPORT_COLUMNS}`,
    [reporterId, id, reason, note],
  );
  return rows[0];
};

export const countReportsByReporter = async (client, reporterId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM reports WHERE reporter_id = $1',
    [reporterId],
  );
  return rows[0].total;
};

export const findReportsByReporter = async (client, reporterId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${REPORT_COLUMNS}
       FROM reports r
      WHERE r.reporter_id = $1
      ORDER BY r.created_at DESC, r.id
      LIMIT $2 OFFSET $3`,
    [reporterId, limit, offset],
  );
  return rows;
};

// Staff queue (FR-36c). Filters arrive from an allow-list in the validator.
const QUEUE_FILTER = `($1::report_status IS NULL OR r.status = $1)
        AND ($2::text IS NULL OR ${TARGET_TYPE} = $2)`;

export const countReportsForStaff = async (client, { status, targetType }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM reports r WHERE ${QUEUE_FILTER}`,
    [status, targetType],
  );
  return rows[0].total;
};

export const findReportsForStaff = async (client, { status, targetType }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${REPORT_COLUMNS}, r.reporter_id, p.full_name AS reporter_name, r.handled_by
       FROM reports r
       JOIN user_public_profiles p ON p.id = r.reporter_id
      WHERE ${QUEUE_FILTER}
      ORDER BY r.created_at, r.id
      LIMIT $3 OFFSET $4`,
    [status, targetType, limit, offset],
  );
  return rows;
};

export const findReportForStaff = async (client, reportId) => {
  const { rows } = await client.query(
    `SELECT ${REPORT_COLUMNS}, r.handled_by,
            json_build_object('id', p.id, 'full_name', p.full_name, 'role', p.role) AS reporter
       FROM reports r
       JOIN user_public_profiles p ON p.id = r.reporter_id
      WHERE r.id = $1`,
    [reportId],
  );
  return rows[0] ?? null;
};

// The status is checked after this lock, so two staff acting at once cannot both succeed.
export const lockReport = async (client, reportId) => {
  const { rows } = await client.query(
    `SELECT id, reporter_id, status, outcome
       FROM reports
      WHERE id = $1
      FOR UPDATE`,
    [reportId],
  );
  return rows[0] ?? null;
};

export const updateReportStatus = async (client, reportId, { status, outcome, handledBy, handled }) => {
  const { rows } = await client.query(
    `UPDATE reports AS r
        SET status = $2,
            outcome = coalesce($3, outcome),
            handled_by = $4,
            handled_at = CASE WHEN $5::boolean THEN now() ELSE handled_at END
      WHERE id = $1
      RETURNING ${REPORT_COLUMNS}, r.handled_by`,
    [reportId, status, outcome, handledBy, handled],
  );
  return rows[0];
};

// Target details for the staff view (FR-36c). A message target shows that one message only; the
// rest of the chat needs the audited transcript endpoint (FR-13f).
const STAFF_TARGET = {
  listing: `SELECT l.id, l.status, l.farmer_id, l.crop_id, c.name_bn AS crop_name_bn,
                   c.name_en AS crop_name_en, r.variety, r.description, r.pickup_area
              FROM listings l
              JOIN crops c ON c.id = l.crop_id
              LEFT JOIN LATERAL (
                     SELECT x.variety, x.description, x.pickup_area
                       FROM listing_revisions x
                      WHERE x.listing_id = l.id
                      -- The live version, or else the newest one, is what the reporter saw.
                      ORDER BY (x.id = l.live_revision_id) DESC, x.revision_no DESC
                      LIMIT 1) r ON true
             WHERE l.id = $1`,
  message: `SELECT id, conversation_id, sender_id, body, was_masked, created_at
              FROM messages
             WHERE id = $1`,
  user: `SELECT p.id, p.full_name, p.role, p.account_status, p.business_name,
                (SELECT count(*)::int FROM masking_events e WHERE e.user_id = p.id)
                  AS masking_event_count
           FROM user_public_profiles p
          WHERE p.id = $1`,
  demand_request: `SELECT d.id, d.buyer_id, d.crop_id, c.name_bn AS crop_name_bn,
                          c.name_en AS crop_name_en, d.quantity::text AS quantity,
                          un.code AS unit_code, d.required_by, d.notes, d.status
                     FROM demand_requests d
                     JOIN crops c  ON c.id = d.crop_id
                     JOIN units un ON un.id = d.unit_id
                    WHERE d.id = $1`,
  demand_offer: `SELECT o.id, o.demand_id, o.farmer_id, o.quantity::text AS quantity,
                        un.code AS unit_code, o.price_per_unit::text AS price_per_unit,
                        o.available_on, o.note, o.status
                   FROM demand_offers o
                   JOIN units un ON un.id = o.unit_id
                  WHERE o.id = $1`,
};

export const findReportTargetForStaff = async (client, { type, id }) => {
  const { rows } = await client.query(STAFF_TARGET[type], [id]);
  return rows[0] ?? null;
};
