// FR-24e, FR-39b, decision 7: an invoice or receipt as a printable HTML page, built on demand from
// the stored amounts. Every value is escaped: names, addresses and crop names are user text.

const TITLES = {
  invoice: { en: 'Invoice', bn: 'চালান' },
  receipt: { en: 'Payment receipt', bn: 'পেমেন্ট রসিদ' },
};

const ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

export const escapeHtml = (value) =>
  String(value ?? '').replace(/[&<>"']/g, (character) => ESCAPES[character]);

// Grouped digits on the text itself: money never becomes a JS number.
const money = (text) => {
  const [whole, fraction] = String(text ?? '0').split('.');
  return `${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}${fraction ? `.${fraction}` : ''}`;
};

// Shown in Bangladesh time; the stored value stays UTC.
const dhakaTime = (value) =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Dhaka',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(value instanceof Date ? value : new Date(value));

const row = (label, value, { strong = false } = {}) => {
  const cell = strong ? `<strong>${escapeHtml(value)}</strong>` : escapeHtml(value);
  return `<tr><th scope="row">${escapeHtml(label)}</th><td>${cell}</td></tr>`;
};

const address = (place) =>
  [
    place?.address_line,
    place?.landmark,
    place?.upazila_name_en ?? place?.upazila_name_bn,
    place?.district_name_en ?? place?.district_name_bn,
  ]
    .filter((part) => typeof part === 'string' && part)
    .join(', ');

export const invoiceFileName = (invoice) => `${invoice.document_number}.html`;

export const renderInvoiceHtml = (invoice) => {
  const a = invoice.amounts;
  const currency = a.currency;
  const title = TITLES[invoice.kind];
  const amountRows = [
    row('Subtotal', `${currency} ${money(a.subtotal)}`),
    row('Delivery charge', `${currency} ${money(a.delivery_charge)}`),
    row('Platform charge', `${currency} ${money(a.platform_charge)}`),
    // FR-23c: a discount line only when a promotion applied.
    ...(a.discount && a.discount !== '0.00'
      ? [row('Discount', `- ${currency} ${money(a.discount)}`)]
      : []),
    row('Total payable', `${currency} ${money(a.total_payable)}`, { strong: true }),
    ...(a.paid_before && a.paid_before !== '0.00'
      ? [row('Paid earlier', `${currency} ${money(a.paid_before)}`)]
      : []),
    row(
      invoice.kind === 'receipt' ? 'Amount received' : 'Amount of this payment',
      `${currency} ${money(a.amount_paid)}`,
      { strong: true },
    ),
  ];
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(invoice.document_number)}</title>
<style>
body { font-family: "Noto Sans Bengali", "Noto Sans", Arial, sans-serif; margin: 2rem; color: #1a1a1a; }
h1 { margin: 0 0 .25rem; font-size: 1.5rem; }
table { border-collapse: collapse; width: 100%; max-width: 40rem; margin: 1rem 0; }
th, td { text-align: left; padding: .35rem .5rem; border-bottom: 1px solid #ddd; vertical-align: top; }
th { width: 45%; font-weight: normal; color: #555; }
.muted { color: #555; font-size: .9rem; }
@media print { body { margin: 0; } }
</style>
</head>
<body>
<h1>HarvestX · ${escapeHtml(title.en)} / ${escapeHtml(title.bn)}</h1>
<p class="muted">${escapeHtml(invoice.document_number)} ·
Issued ${escapeHtml(dhakaTime(invoice.issued_at))} (Asia/Dhaka)</p>
<table>
${row('Order', a.order_number)}
${row('Buyer', a.business_name ? `${a.buyer_name} (${a.business_name})` : a.buyer_name)}
${row('Farmer', a.farmer_name)}
${row('Deliver to', address(a.delivery_address))}
${row('Crop', `${a.crop_name_en} / ${a.crop_name_bn}${a.variety ? ` (${a.variety})` : ''}`)}
${row('Quantity', `${a.quantity} ${a.unit_code}`)}
${row('Unit price', `${currency} ${money(a.unit_price)} per ${a.unit_code}`)}
</table>
<table>
${amountRows.join('\n')}
</table>
<table>
${row('Payment reference', a.payment_reference)}
${row('Gateway transaction', a.provider_txn_id)}
</table>
<p class="muted">All amounts in Bangladeshi Taka (BDT).
Terms version ${escapeHtml(a.snapshot_version)}.</p>
</body>
</html>
`;
};
