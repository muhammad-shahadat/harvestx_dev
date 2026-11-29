// The encrypted card number is never selected: only farmer_card_last4 leaves the database.
const DETAILS = `CASE a.kind
           WHEN 'farmer' THEN (
             SELECT json_build_object(
                      'full_name', f.full_name, 'district_id', f.district_id,
                      'upazila_id', f.upazila_id, 'farm_address', f.farm_address,
                      'farmer_card_last4', f.farmer_card_last4)
               FROM farmer_application_details f
              WHERE f.application_id = a.id)
           ELSE (
             SELECT json_build_object(
                      'business_name', b.business_name, 'business_type', b.business_type,
                      'contact_person', b.contact_person, 'mobile', b.mobile,
                      'address_line', b.address_line, 'district_id', b.district_id,
                      'upazila_id', b.upazila_id)
               FROM buyer_application_details b
              WHERE b.application_id = a.id)
         END AS details`;

// The applicant's own view: no documents and no deciding administrator (FR-3e, FR-4e).
const OWN_SELECT = `SELECT a.id, a.kind, a.status, a.decision_reason, a.submitted_at, a.decided_at,
         a.supersedes_id, ${DETAILS}
    FROM role_applications a`;

export const countOwnApplications = async (client, userId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM role_applications WHERE user_id = $1',
    [userId],
  );
  return rows[0].total;
};

export const findOwnApplications = async (client, userId, { limit, offset }) => {
  const { rows } = await client.query(
    `${OWN_SELECT}
      WHERE a.user_id = $1
      ORDER BY a.submitted_at DESC, a.id DESC
      LIMIT $2 OFFSET $3`,
    [userId, limit, offset],
  );
  return rows;
};

export const findOwnApplicationById = async (client, userId, applicationId) => {
  const { rows } = await client.query(`${OWN_SELECT} WHERE a.id = $2 AND a.user_id = $1`, [
    userId,
    applicationId,
  ]);
  return rows[0] ?? null;
};

export const hasPendingApplication = async (client, userId) => {
  const { rowCount } = await client.query(
    "SELECT 1 FROM role_applications WHERE user_id = $1 AND status = 'pending'",
    [userId],
  );
  return rowCount > 0;
};

export const findLastApplicationOfKind = async (client, userId, kind) => {
  const { rows } = await client.query(
    `SELECT id, status
       FROM role_applications
      WHERE user_id = $1 AND kind = $2
      ORDER BY submitted_at DESC, id DESC
      LIMIT 1`,
    [userId, kind],
  );
  return rows[0] ?? null;
};

export const insertApplication = async (client, userId, { kind, supersedesId }) => {
  const { rows } = await client.query(
    `INSERT INTO role_applications (user_id, kind, supersedes_id)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [userId, kind, supersedesId],
  );
  return rows[0].id;
};

export const insertFarmerDetails = async (client, applicationId, details) => {
  await client.query(
    `INSERT INTO farmer_application_details (application_id, full_name, district_id, upazila_id,
                                             farm_address, farmer_card_number_enc,
                                             farmer_card_last4)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      applicationId,
      details.full_name,
      details.district_id,
      details.upazila_id,
      details.farm_address,
      details.farmer_card_number_enc,
      details.farmer_card_last4,
    ],
  );
};

export const insertBuyerDetails = async (client, applicationId, details) => {
  await client.query(
    `INSERT INTO buyer_application_details (application_id, business_name, business_type,
                                            contact_person, mobile, address_line, district_id,
                                            upazila_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      applicationId,
      details.business_name,
      details.business_type,
      details.contact_person,
      details.mobile,
      details.address_line,
      details.district_id,
      details.upazila_id,
    ],
  );
};

export const insertApplicationDocument = async (client, applicationId, attachmentId, docType) => {
  await client.query(
    `INSERT INTO application_documents (application_id, attachment_id, doc_type)
     VALUES ($1, $2, $3)`,
    [applicationId, attachmentId, docType],
  );
};

// Everything below is for staff with the `approvals` permission, or for a decision they make.

const STAFF_FILTER = `($1::application_status IS NULL OR a.status = $1)
        AND ($2::application_kind IS NULL OR a.kind = $2)`;

export const countApplications = async (client, { status, kind }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM role_applications a WHERE ${STAFF_FILTER}`,
    [status, kind],
  );
  return rows[0].total;
};

// Oldest first: it is a review queue.
export const findApplications = async (client, { status, kind }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT a.id, a.kind, a.status, a.submitted_at, a.decided_at, a.user_id,
            u.full_name AS applicant_name, u.email AS applicant_email, ${DETAILS}
       FROM role_applications a
       JOIN users u ON u.id = a.user_id
      WHERE ${STAFF_FILTER}
      ORDER BY a.submitted_at, a.id
      LIMIT $3 OFFSET $4`,
    [status, kind, limit, offset],
  );
  return rows;
};

// Includes mobile_number, which administrators may see (FR-1f).
export const findApplicationDetail = async (client, applicationId) => {
  const { rows } = await client.query(
    `SELECT a.id, a.kind, a.status, a.decision_reason, a.submitted_at, a.decided_at,
            a.decided_by, a.supersedes_id, a.user_id, u.full_name AS applicant_name,
            u.email AS applicant_email, u.mobile_number, u.role, u.account_status, ${DETAILS}
       FROM role_applications a
       JOIN users u ON u.id = a.user_id
      WHERE a.id = $1`,
    [applicationId],
  );
  return rows[0] ?? null;
};

// No storage key: a document is reached only through its signed-URL route.
export const findApplicationDocuments = async (client, applicationId) => {
  const { rows } = await client.query(
    `SELECT d.attachment_id, d.doc_type, f.mime_type, f.byte_size::int AS byte_size, f.created_at
       FROM application_documents d
       JOIN attachments f ON f.id = d.attachment_id
      WHERE d.application_id = $1
      ORDER BY d.doc_type, d.attachment_id`,
    [applicationId],
  );
  return rows;
};

// Both ids must match, so an attachment cannot be opened through another application.
export const findApplicationDocument = async (client, applicationId, attachmentId) => {
  const { rows } = await client.query(
    `SELECT f.storage_key, f.mime_type
       FROM application_documents d
       JOIN attachments f ON f.id = d.attachment_id
      WHERE d.application_id = $1 AND d.attachment_id = $2 AND f.bucket = 'private'`,
    [applicationId, attachmentId],
  );
  return rows[0] ?? null;
};

export const findApplicantId = async (client, applicationId) => {
  const { rows } = await client.query('SELECT user_id FROM role_applications WHERE id = $1', [
    applicationId,
  ]);
  return rows[0]?.user_id ?? null;
};

export const lockApplication = async (client, applicationId) => {
  const { rows } = await client.query(
    `SELECT id, user_id, kind, status
       FROM role_applications
      WHERE id = $1
        FOR UPDATE`,
    [applicationId],
  );
  return rows[0] ?? null;
};

export const findFarmerDetailsForApproval = async (client, applicationId) => {
  const { rows } = await client.query(
    `SELECT district_id, upazila_id
       FROM farmer_application_details
      WHERE application_id = $1`,
    [applicationId],
  );
  return rows[0] ?? null;
};

export const findBuyerDetailsForApproval = async (client, applicationId) => {
  const { rows } = await client.query(
    `SELECT business_name, business_type, contact_person, mobile, address_line, district_id,
            upazila_id
       FROM buyer_application_details
      WHERE application_id = $1`,
    [applicationId],
  );
  return rows[0] ?? null;
};

export const updateApplicationDecision = async (
  client,
  applicationId,
  { status, decidedBy, reason },
) => {
  const { rows } = await client.query(
    `UPDATE role_applications
        SET status = $2, decided_by = $3, decided_at = now(), decision_reason = $4
      WHERE id = $1 AND status = 'pending'
      RETURNING id, kind, status, decision_reason, decided_at`,
    [applicationId, status, decidedBy, reason],
  );
  return rows[0] ?? null;
};
