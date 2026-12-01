// FR-13f. Staff may read a chat only through an open case that concerns it. Each function answers
// whether the given case is still open and is tied to this conversation.

// A report reaches a chat only through a reported message (reports have no conversation column).
export const isReportLinkedToConversation = async (client, reportId, conversationId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM reports r
         JOIN messages m ON m.id = r.target_message_id
        WHERE r.id = $1 AND m.conversation_id = $2 AND r.status IN ('open', 'under_review')
     ) AS linked`,
    [reportId, conversationId],
  );
  return rows[0].linked;
};

// A complaint reaches a chat through the order that the chat produced.
export const isComplaintLinkedToConversation = async (client, complaintId, conversationId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM complaints k
         JOIN orders o ON o.id = k.order_id
        WHERE k.id = $1 AND o.conversation_id = $2 AND k.status <> 'resolved'
     ) AS linked`,
    [complaintId, conversationId],
  );
  return rows[0].linked;
};

export const isSupportRequestLinkedToConversation = async (client, supportRequestId, conversationId) => {
  const { rows } = await client.query(
    `SELECT EXISTS (
       SELECT 1
         FROM support_requests
        WHERE id = $1 AND conversation_id = $2 AND status NOT IN ('resolved', 'closed')
     ) AS linked`,
    [supportRequestId, conversationId],
  );
  return rows[0].linked;
};
