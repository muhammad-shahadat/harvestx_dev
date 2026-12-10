// Verification documents and evidence live in the private bucket (FR-40d).
export const insertPrivateAttachment = async (
  client,
  { storageKey, mimeType, byteSize, uploadedBy },
) => {
  const { rows } = await client.query(
    `INSERT INTO attachments (bucket, storage_key, mime_type, byte_size, uploaded_by)
     VALUES ('private', $1, $2, $3, $4)
     RETURNING id`,
    [storageKey, mimeType, byteSize, uploadedBy],
  );
  return rows[0].id;
};
