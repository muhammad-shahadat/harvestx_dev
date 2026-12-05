import { scopeFilter, scopeValue } from './orderModel.js';

// FR-20b, FR-20d. A proposal belongs to its order: every query joins the order and filters there.
// At most one proposal per order is pending (partial unique index).

const PROPOSAL_COLUMNS = `p.id, p.order_id, p.quantity, p.unit_price, p.delivery_date, p.status,
         p.deadline_at, p.created_at`;

// The confirmation period is the snapshot's copy of the setting (FR-38b).
export const insertChangeProposal = async (
  client,
  farmerId,
  orderId,
  { quantity, unitPrice, deliveryDate },
) => {
  const { rows } = await client.query(
    `INSERT INTO order_change_proposals (order_id, proposed_by, quantity, unit_price,
                                         delivery_date, deadline_at)
     SELECT o.id, $2, $3::numeric, $4::numeric, $5::date,
            now() + make_interval(
              hours => (s.settings_used #>> '{change_confirm_period_hours,value}')::int)
       FROM orders o
       JOIN order_snapshots s ON s.id = o.current_snapshot_id
      WHERE o.id = $1 AND o.farmer_id = $2
     RETURNING id, deadline_at`,
    [orderId, farmerId, quantity, unitPrice, deliveryDate],
  );
  return rows[0] ?? null;
};

// The buyer's view of the pending proposal, locked so a confirm and a decline cannot both win.
export const lockPendingProposal = async (client, buyerId, orderId) => {
  const { rows } = await client.query(
    `SELECT ${PROPOSAL_COLUMNS}, p.deadline_at > now() AS is_open
       FROM order_change_proposals p
       JOIN orders o ON o.id = p.order_id
      WHERE p.order_id = $2 AND o.buyer_id = $1 AND p.status = 'pending'
        FOR UPDATE OF p`,
    [buyerId, orderId],
  );
  return rows[0] ?? null;
};

export const closeChangeProposal = async (client, scope, proposalId, status) => {
  const { rowCount } = await client.query(
    `UPDATE order_change_proposals p
        SET status = $3, responded_at = now()
       FROM orders o
      WHERE p.id = $1 AND o.id = p.order_id AND ${scopeFilter(2)} AND p.status = 'pending'`,
    [proposalId, scopeValue(scope), status],
  );
  return rowCount > 0;
};

// A cancelled order leaves no proposal waiting for an answer.
export const closePendingProposals = async (client, scope, orderId, status) => {
  await client.query(
    `UPDATE order_change_proposals p
        SET status = $3, responded_at = now()
       FROM orders o
      WHERE p.order_id = $1 AND o.id = p.order_id AND ${scopeFilter(2)} AND p.status = 'pending'`,
    [orderId, scopeValue(scope), status],
  );
};

// FR-20d job: no answer by the deadline ends the order. Both rows are locked and skipped when
// another run holds them; a second run finds nothing pending.
export const expireDueChangeProposals = async (client, limit) => {
  const { rows } = await client.query(
    `WITH due AS (
       SELECT p.id AS proposal_id, o.id AS order_id
         FROM order_change_proposals p
         JOIN orders o ON o.id = p.order_id
        WHERE p.status = 'pending' AND p.deadline_at <= now()
          AND o.order_status = 'changes_proposed'
        ORDER BY p.deadline_at, p.id
        LIMIT $1
          FOR UPDATE OF p, o SKIP LOCKED
     ),
     closed AS (
       UPDATE order_change_proposals p
          SET status = 'expired', responded_at = now()
         FROM due
        WHERE p.id = due.proposal_id
       RETURNING p.order_id
     )
     UPDATE orders o
        SET order_status = 'expired'
       FROM closed
      WHERE o.id = closed.order_id AND o.order_status = 'changes_proposed'
     RETURNING o.id, o.order_number, o.buyer_id, o.farmer_id`,
    [limit],
  );
  return rows;
};
