// Orders and acknowledgements refer to (kind, version), so a version is never changed:
// a new text is a new version (FR-22a, FR-38a).
const COLUMNS = 'id, kind, version, body_bn, body_en, effective_from, created_at';

export const findCurrentPolicies = async (client) => {
  const { rows } = await client.query(
    `SELECT DISTINCT ON (kind) ${COLUMNS}
       FROM policy_documents
      ORDER BY kind, version DESC`,
  );
  return rows;
};

export const findPolicy = async (client, kind, version) => {
  const { rows } = await client.query(
    `SELECT ${COLUMNS} FROM policy_documents WHERE kind = $1 AND version = $2`,
    [kind, version],
  );
  return rows[0] ?? null;
};

// One lock per kind makes "highest version + 1" safe; UNIQUE (kind, version) is the backstop.
export const lockPolicyKind = async (client, kind) => {
  await client.query("SELECT pg_advisory_xact_lock(hashtext('policy_document:' || $1))", [kind]);
};

export const insertPolicyVersion = async (client, { kind, bodyBn, bodyEn, createdBy }) => {
  const { rows } = await client.query(
    `INSERT INTO policy_documents (kind, version, body_bn, body_en, created_by)
     SELECT $1::text, coalesce(max(version), 0) + 1, $2, $3, $4
       FROM policy_documents
      WHERE kind = $1::text
     RETURNING ${COLUMNS}`,
    [kind, bodyBn, bodyEn, createdBy],
  );
  return rows[0];
};
