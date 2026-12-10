// FR-38d. A spreadsheet runs a cell that starts like a formula, even inside quotes, so such a cell
// gets a leading apostrophe and is shown as the text it is.
const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n\t]|^'/;
// Lets Excel read the file as UTF-8, so Bengali names stay readable.
const BYTE_ORDER_MARK = String.fromCharCode(0xfeff);

export const csvCell = (value) => {
  if (value === null || value === undefined) {
    return '';
  }
  let text = value instanceof Date ? value.toISOString() : String(value);
  if (FORMULA_START.test(text)) {
    text = `'${text}`;
  }
  return NEEDS_QUOTES.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

export const toCsv = (columns, rows) => {
  const lines = [columns, ...rows.map((row) => columns.map((column) => row[column]))];
  return `${BYTE_ORDER_MARK}${lines.map((cells) => cells.map(csvCell).join(',')).join('\r\n')}\r\n`;
};
