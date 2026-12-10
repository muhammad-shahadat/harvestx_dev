// FR-38d. Staff only: every route requires `reconciliation`, so there is no owner filter. No
// addresses, names of people or contact numbers are exported (FR-1f).

// $1 and $2 are Dhaka calendar days, both included.
const between = (column) =>
  `${column} >= $1::date::timestamp AT TIME ZONE 'Asia/Dhaka'
        AND ${column} < ($2::date + 1)::timestamp AT TIME ZONE 'Asia/Dhaka'`;

// An order that ended without a sale adds to the counts but not to quantity or value.
const NO_SALE = `('cancelled', 'rejected', 'expired')`;

// `columns` is the CSV header.
const REPORTS = {
  orders: {
    columns: [
      'order_id', 'order_number', 'created_at', 'source', 'order_status', 'payment_status',
      'delivery_status', 'acceptance_status', 'buyer_id', 'farmer_id', 'crop_name_en',
      'crop_name_bn', 'unit_code', 'quantity', 'unit_price', 'subtotal', 'delivery_charge',
      'platform_charge', 'discount', 'total_payable', 'refund_total',
    ],
    sql: `SELECT o.id AS order_id, o.order_number, o.created_at, o.source, o.order_status,
                 o.payment_status, o.delivery_status, o.acceptance_status, o.buyer_id,
                 o.farmer_id, s.crop_name_en, s.crop_name_bn, s.unit_code, s.quantity,
                 s.unit_price, s.subtotal, s.delivery_charge, s.platform_charge, s.discount,
                 s.total_payable, o.refund_total
            FROM orders o
            JOIN order_snapshots s ON s.id = o.current_snapshot_id
           WHERE ${between('o.created_at')}
           ORDER BY o.created_at, o.id`,
  },
  payments: {
    columns: [
      'payment_id', 'order_id', 'order_number', 'attempt_no', 'gateway', 'merchant_ref',
      'provider_txn_id', 'amount', 'currency', 'status', 'is_late', 'late_resolution',
      'initiated_at', 'verified_at',
    ],
    sql: `SELECT p.id AS payment_id, p.order_id, o.order_number, p.attempt_no, p.gateway,
                 p.merchant_ref, p.provider_txn_id, p.amount, p.currency, p.status, p.is_late,
                 p.late_resolution, p.initiated_at, p.verified_at
            FROM payments p
            JOIN orders o ON o.id = p.order_id
           WHERE ${between('p.initiated_at')}
           ORDER BY p.initiated_at, p.id`,
  },
  refunds: {
    columns: [
      'refund_id', 'order_id', 'order_number', 'payment_id', 'amount', 'currency', 'category',
      'reason', 'affects_product_value', 'status', 'provider_refund_ref', 'created_at',
      'processed_at', 'failure_reason',
    ],
    sql: `SELECT f.id AS refund_id, f.order_id, o.order_number, f.payment_id, f.amount,
                 f.currency, f.category, f.reason, f.affects_product_value, f.status,
                 f.provider_refund_ref, f.created_at, f.processed_at, f.failure_reason
            FROM refunds f
            JOIN orders o ON o.id = f.order_id
           WHERE ${between('f.created_at')}
           ORDER BY f.created_at, f.id`,
  },
  payouts: {
    columns: [
      'payout_id', 'order_id', 'order_number', 'farmer_id', 'amount', 'currency', 'status',
      'channel', 'reference', 'paid_on', 'attempt_no', 'reason', 'created_at',
    ],
    sql: `SELECT y.id AS payout_id, y.order_id, o.order_number, y.farmer_id, y.amount,
                 y.currency, y.status, y.channel, y.reference, y.paid_on, y.attempt_no,
                 y.reason, y.created_at
            FROM payouts y
            JOIN orders o ON o.id = y.order_id
           WHERE ${between('y.created_at')}
           ORDER BY y.created_at, y.id`,
  },
  // The district the crop comes from: the listing's, or the farmer's for an order without one.
  'orders-by-district-crop': {
    columns: [
      'district_id', 'district_name_en', 'district_name_bn', 'crop_id', 'crop_name_en',
      'crop_name_bn', 'order_count', 'completed_order_count', 'ended_without_sale_count',
      'quantity_kg', 'product_value',
    ],
    sql: `SELECT d.id AS district_id, d.name_en AS district_name_en,
                 d.name_bn AS district_name_bn, c.id AS crop_id, c.name_en AS crop_name_en,
                 c.name_bn AS crop_name_bn, count(*)::int AS order_count,
                 count(*) FILTER (WHERE o.order_status = 'completed')::int
                   AS completed_order_count,
                 count(*) FILTER (WHERE o.order_status IN ${NO_SALE})::int
                   AS ended_without_sale_count,
                 coalesce(sum(s.quantity_kg) FILTER (WHERE o.order_status NOT IN ${NO_SALE}), 0)
                   ::numeric(20,3) AS quantity_kg,
                 coalesce(sum(s.subtotal) FILTER (WHERE o.order_status NOT IN ${NO_SALE}), 0)
                   ::numeric(20,2) AS product_value
            FROM orders o
            JOIN order_snapshots s  ON s.id = o.current_snapshot_id
            JOIN farmer_profiles fp ON fp.user_id = o.farmer_id
            LEFT JOIN listings l    ON l.id = o.listing_id
            JOIN districts d        ON d.id = coalesce(l.district_id, fp.district_id)
            JOIN crops c            ON c.id = s.crop_id
           WHERE ${between('o.created_at')}
           GROUP BY d.id, d.name_en, d.name_bn, c.id, c.name_en, c.name_bn
           ORDER BY d.name_en, d.id, c.name_en, c.id`,
  },
};

export const REPORT_NAMES = Object.keys(REPORTS);

export const findReportRows = async (client, name, { from, to }, limit) => {
  if (!Object.hasOwn(REPORTS, name)) {
    throw new Error(`Unknown report: ${name}`);
  }
  const { columns, sql } = REPORTS[name];
  const { rows } = await client.query(`${sql} LIMIT $3`, [from, to, limit]);
  return { columns, rows };
};
