// FR-37c, FR-37d, FR-40g. A support request belongs to its requester: every owner query matches
// requester_id, and messages and attachments join the request and filter there.
// SUPPORT_STAFF is only for the routes that require an administrator holding `reports`.

export const SUPPORT_STAFF = Object.freeze({ staff: true });

const scopeValue = (scope) => {
  if (scope.staff === true) {
    return null;
  }
  if (!scope.ownerId) {
    throw new Error('A support scope needs an owner id');
  }
  return scope.ownerId;
};

const inScope = (index) => `($${index}::uuid IS NULL OR r.requester_id = $${index})`;

const OWNER_COLUMNS = `r.id, r.subject, r.status, r.order_id, o.order_number, r.conversation_id,
         r.created_at, r.updated_at`;

// Staff also see who asked and who is handling it. No contact numbers (FR-1f).
const STAFF_COLUMNS = `${OWNER_COLUMNS}, r.assigned_to, a.full_name AS assignee_name,
         json_build_object('id', u.id, 'full_name', u.full_name, 'role', u.role,
                           'account_status', u.account_status) AS requester`;

const OWNER_FROM = `FROM support_requests r
       LEFT JOIN orders o ON o.id = r.order_id`;

const STAFF_FROM = `${OWNER_FROM}
       JOIN users u      ON u.id = r.requester_id
       LEFT JOIN users a ON a.id = r.assigned_to`;

const viewOf = (scope) =>
  scope.staff === true ? [STAFF_COLUMNS, STAFF_FROM] : [OWNER_COLUMNS, OWNER_FROM];

// FR-37c: a request may only point at the caller's own order or chat, as its buyer or farmer.
export const isOrderOfUser = async (client, userId, orderId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM orders
                     WHERE id = $2 AND (buyer_id = $1 OR farmer_id = $1)) AS mine`,
    [userId, orderId],
  );
  return rows[0].mine;
};

export const isConversationOfUser = async (client, userId, conversationId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (SELECT 1 FROM conversations
                     WHERE id = $2 AND (buyer_id = $1 OR farmer_id = $1)) AS mine`,
    [userId, conversationId],
  );
  return rows[0].mine;
};

// Nothing is inserted if a linked order or chat is not the requester's.
export const insertSupportRequest = async (
  client,
  requesterId,
  { subject, orderId, conversationId },
) => {
  const { rows } = await client.query(
    `INSERT INTO support_requests (requester_id, order_id, conversation_id, subject)
     SELECT $1::uuid, $2::uuid, $3::uuid, $4::text
      WHERE ($2::uuid IS NULL OR EXISTS (SELECT 1 FROM orders
              WHERE id = $2 AND (buyer_id = $1 OR farmer_id = $1)))
        AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM conversations
              WHERE id = $3 AND (buyer_id = $1 OR farmer_id = $1)))
     RETURNING id`,
    [requesterId, orderId, conversationId, subject],
  );
  return rows[0]?.id ?? null;
};

// is_staff is worked out here and never sent by anyone: whoever may write to a request and is not
// its requester is staff.
export const insertSupportMessage = async (client, scope, { requestId, authorId, body }) => {
  const { rows } = await client.query(
    `INSERT INTO support_messages (support_request_id, author_id, body, is_staff)
     SELECT r.id, $3::uuid, $4::text, r.requester_id <> $3::uuid
       FROM support_requests r
      WHERE r.id = $1 AND ${inScope(2)}
     RETURNING id, is_staff`,
    [requestId, scopeValue(scope), authorId, body],
  );
  return rows[0] ?? null;
};

export const insertMessageAttachment = async (client, messageId, attachmentId) => {
  await client.query(
    `INSERT INTO support_message_attachments (support_message_id, attachment_id)
     VALUES ($1, $2)`,
    [messageId, attachmentId],
  );
};

export const countOwnSupportRequests = async (client, ownerId, { status }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total
       FROM support_requests r
      WHERE r.requester_id = $1 AND ($2::support_status IS NULL OR r.status = $2)`,
    [ownerId, status],
  );
  return rows[0].total;
};

export const findOwnSupportRequests = async (client, ownerId, { status }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${OWNER_COLUMNS}
       ${OWNER_FROM}
      WHERE r.requester_id = $1 AND ($2::support_status IS NULL OR r.status = $2)
      ORDER BY r.created_at DESC, r.id DESC
      LIMIT $3 OFFSET $4`,
    [ownerId, status, limit, offset],
  );
  return rows;
};

const QUEUE_FILTER = `($1::support_status IS NULL OR r.status = $1)
        AND ($2::uuid IS NULL OR r.assigned_to = $2)`;

export const countSupportQueue = async (client, { status, assignedTo }) => {
  const { rows } = await client.query(
    `SELECT count(*)::int AS total FROM support_requests r WHERE ${QUEUE_FILTER}`,
    [status, assignedTo],
  );
  return rows[0].total;
};

// Unfinished work first, the longest untouched at the top.
export const findSupportQueue = async (client, { status, assignedTo }, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${STAFF_COLUMNS}
       ${STAFF_FROM}
      WHERE ${QUEUE_FILTER}
      ORDER BY r.status IN ('resolved', 'closed'), r.updated_at, r.id
      LIMIT $3 OFFSET $4`,
    [status, assignedTo, limit, offset],
  );
  return rows;
};

export const findSupportRequest = async (client, scope, requestId) => {
  const [columns, from] = viewOf(scope);
  const { rows } = await client.query(
    `SELECT ${columns} ${from} WHERE r.id = $1 AND ${inScope(2)}`,
    [requestId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

export const lockSupportRequest = async (client, scope, requestId) => {
  const { rows } = await client.query(
    `SELECT r.id, r.requester_id, r.status, r.assigned_to
       FROM support_requests r
      WHERE r.id = $1 AND ${inScope(2)}
        FOR UPDATE`,
    [requestId, scopeValue(scope)],
  );
  return rows[0] ?? null;
};

// The requester is not told which staff member wrote a reply.
export const findSupportMessages = async (client, scope, requestId) => {
  const author = scope.staff === true ? 'm.author_id, u.full_name AS author_name,' : '';
  const { rows } = await client.query(
    `SELECT m.id, ${author} m.is_staff, m.body, m.created_at,
            coalesce((SELECT json_agg(json_build_object('id', f.id, 'mime_type', f.mime_type,
                                                        'byte_size', f.byte_size)
                                      ORDER BY f.created_at, f.id)
                        FROM support_message_attachments ma
                        JOIN attachments f ON f.id = ma.attachment_id
                       WHERE ma.support_message_id = m.id), '[]'::json) AS attachments
       FROM support_messages m
       JOIN support_requests r ON r.id = m.support_request_id
       JOIN users u            ON u.id = m.author_id
      WHERE r.id = $1 AND ${inScope(2)}
      ORDER BY m.id`,
    [requestId, scopeValue(scope)],
  );
  return rows;
};

export const findSupportAttachment = async (client, scope, requestId, attachmentId) => {
  const { rows } = await client.query(
    `SELECT f.storage_key, f.mime_type
       FROM support_requests r
       JOIN support_messages m             ON m.support_request_id = r.id
       JOIN support_message_attachments ma ON ma.support_message_id = m.id
       JOIN attachments f                  ON f.id = ma.attachment_id
      WHERE r.id = $1 AND ${inScope(2)} AND f.id = $3`,
    [requestId, scopeValue(scope), attachmentId],
  );
  return rows[0] ?? null;
};

// Call after the request is locked.
export const updateSupportRequest = async (client, scope, requestId, { status, assignedTo }) => {
  await client.query(
    `UPDATE support_requests r
        SET status = $3, assigned_to = $4, updated_at = now()
      WHERE r.id = $1 AND ${inScope(2)}`,
    [requestId, scopeValue(scope), status, assignedTo],
  );
};

// Only someone who can actually open the request may be given it.
export const isSupportAssignee = async (client, userId, permission) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM users u
         JOIN staff_permissions sp ON sp.user_id = u.id
        WHERE u.id = $1 AND u.role = 'admin' AND u.account_status = 'active'
          AND sp.permission = $2::staff_permission
     ) AS eligible`,
    [userId, permission],
  );
  return rows[0].eligible;
};
