import { DOCUMENT_PREFIXES } from '../config/payments.js';

// FR-24e, decision 7. An invoice and a receipt for each payment that paid for an order. The
// amounts are copied from the order's current terms when the payment is applied, as text, so the
// document never changes and never passes a number through a JS float. The printable page is
// built from this row on demand (invoiceView.js); nothing is stored in Cloudinary.

// Idempotent: a payment applied twice still has one document of each kind.
export const insertPaymentDocuments = async (client, paymentId) => {
  await client.query(
    `INSERT INTO invoices (order_id, payment_id, kind, document_number, amounts)
     SELECT o.id, p.id, k.kind, k.prefix || '-' || o.order_number || '-' || p.attempt_no,
            jsonb_build_object(
              'currency', p.currency,
              'order_number', o.order_number,
              'snapshot_version', s.version,
              'buyer_name', b.full_name,
              'business_name', bp.business_name,
              'farmer_name', f.full_name,
              'crop_name_bn', s.crop_name_bn,
              'crop_name_en', s.crop_name_en,
              'variety', s.variety,
              'unit_code', s.unit_code,
              'quantity', s.quantity::text,
              'unit_price', s.unit_price::text,
              'subtotal', s.subtotal::text,
              'delivery_charge', coalesce(s.delivery_charge, 0)::numeric(14,2)::text,
              'platform_charge', s.platform_charge::text,
              'discount', s.discount::text,
              'total_payable', s.total_payable::text,
              'paid_before', coalesce(earlier.total, 0)::numeric(14,2)::text,
              'amount_paid', p.amount::text,
              'payment_reference', p.merchant_ref,
              'provider_txn_id', p.provider_txn_id,
              'delivery_address', s.delivery_address)
       FROM payments p
       JOIN orders o           ON o.id = p.order_id
       JOIN order_snapshots s  ON s.id = o.current_snapshot_id
       JOIN users b            ON b.id = o.buyer_id
       JOIN users f            ON f.id = o.farmer_id
       LEFT JOIN buyer_profiles bp ON bp.user_id = o.buyer_id
       LEFT JOIN LATERAL (
         SELECT sum(e.amount) AS total
           FROM payments e
          WHERE e.order_id = o.id AND e.id <> p.id AND e.status = 'succeeded'
            AND (e.late_resolution IS NULL OR e.late_resolution = 'reinstated')
       ) earlier ON true
      CROSS JOIN (VALUES ('invoice', $2), ('receipt', $3)) AS k(kind, prefix)
      WHERE p.id = $1 AND p.status = 'succeeded'
     ON CONFLICT (payment_id, kind) DO NOTHING`,
    [paymentId, DOCUMENT_PREFIXES.invoice, DOCUMENT_PREFIXES.receipt],
  );
};

const LIST_COLUMNS = `i.id, i.order_id, i.payment_id, i.kind, i.document_number, i.amounts,
         i.issued_at`;

export const countOrderInvoices = async (client, orderId) => {
  const { rows } = await client.query(
    'SELECT count(*)::int AS total FROM invoices WHERE order_id = $1',
    [orderId],
  );
  return rows[0].total;
};

// The buyer's own order only: the join filters by buyer.
export const findBuyerOrderInvoices = async (client, buyerId, orderId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${LIST_COLUMNS}
       FROM invoices i
       JOIN orders o ON o.id = i.order_id
      WHERE i.order_id = $2 AND o.buyer_id = $1
      ORDER BY i.issued_at DESC, i.document_number
      LIMIT $3 OFFSET $4`,
    [buyerId, orderId, limit, offset],
  );
  return rows;
};

// Staff only (the route requires `reconciliation`).
export const findOrderInvoicesForStaff = async (client, orderId, { limit, offset }) => {
  const { rows } = await client.query(
    `SELECT ${LIST_COLUMNS}
       FROM invoices i
      WHERE i.order_id = $1
      ORDER BY i.issued_at DESC, i.document_number
      LIMIT $2 OFFSET $3`,
    [orderId, limit, offset],
  );
  return rows;
};

export const findBuyerInvoice = async (client, buyerId, invoiceId) => {
  const { rows } = await client.query(
    `SELECT ${LIST_COLUMNS}
       FROM invoices i
       JOIN orders o ON o.id = i.order_id
      WHERE i.id = $2 AND o.buyer_id = $1`,
    [buyerId, invoiceId],
  );
  return rows[0] ?? null;
};

export const findInvoiceForStaff = async (client, invoiceId) => {
  const { rows } = await client.query(`SELECT ${LIST_COLUMNS} FROM invoices i WHERE i.id = $1`, [
    invoiceId,
  ]);
  return rows[0] ?? null;
};
