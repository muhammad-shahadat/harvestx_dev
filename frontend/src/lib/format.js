import { formatDistanceToNow } from 'date-fns';
import { bn as bnLocale, enUS } from 'date-fns/locale';

const TIME_ZONE = 'Asia/Dhaka';
const BN_DIGITS = ['০', '১', '২', '৩', '৪', '৫', '৬', '৭', '৮', '৯'];

const intlLocale = (lang) => (lang === 'en' ? 'en-BD' : 'bn-BD');

const numberFormats = new Map();
function numberFormat(lang, min, max) {
  const key = `${lang}:${min}:${max}`;
  if (!numberFormats.has(key)) {
    numberFormats.set(
      key,
      new Intl.NumberFormat(intlLocale(lang), {
        minimumFractionDigits: min,
        maximumFractionDigits: max,
      }),
    );
  }
  return numberFormats.get(key);
}

const isBlank = (v) => v === null || v === undefined || v === '';

/** Replace Latin digits with Bengali digits when the language is Bengali. */
export function toLocaleDigits(value, lang = 'bn') {
  const text = String(value ?? '');
  if (lang === 'en') return text;
  return text.replace(/[0-9]/g, (d) => BN_DIGITS[Number(d)]);
}

/** Name for the current language, falling back to the other one. */
export function pickName(obj, lang = 'bn') {
  if (!obj) return '';
  const primary = lang === 'en' ? obj.name_en : obj.name_bn;
  const other = lang === 'en' ? obj.name_bn : obj.name_en;
  return primary || other || '';
}

/**
 * Money string from the server ("1250.5") -> "৳১,২৫০.৫০" / "৳1,250.50".
 * The string goes straight to Intl, which keeps exact decimals: no float conversion.
 */
export function formatMoney(value, lang = 'bn') {
  if (isBlank(value)) return '';
  return `৳${numberFormat(lang, 2, 2).format(String(value))}`;
}

/** Quantity string ("120.500") plus unit (object with name_bn/name_en, or a plain string). */
export function formatQuantity(value, unit, lang = 'bn') {
  if (isBlank(value)) return '';
  const amount = numberFormat(lang, 0, 3).format(String(value));
  const unitName = typeof unit === 'string' ? unit : pickName(unit, lang);
  return unitName ? `${amount} ${unitName}` : amount;
}

/** Price per unit: "৳৪৫ / কেজি". Whole amounts drop the ".00". */
export function formatPricePerUnit(value, unit, lang = 'bn') {
  if (isBlank(value)) return '';
  const whole = /^\d+(\.0+)?$/.test(String(value));
  const amount = `৳${numberFormat(lang, whole ? 0 : 2, 2).format(String(value))}`;
  const unitName = typeof unit === 'string' ? unit : pickName(unit, lang);
  return unitName ? `${amount} / ${unitName}` : amount;
}

const dateTimeFormats = new Map();
function dateTimeFormat(lang) {
  if (!dateTimeFormats.has(lang)) {
    dateTimeFormats.set(
      lang,
      new Intl.DateTimeFormat(intlLocale(lang), {
        timeZone: TIME_ZONE,
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }),
    );
  }
  return dateTimeFormats.get(lang);
}

/** UTC ISO instant -> Dhaka date and time. */
export function formatDateTime(iso, lang = 'bn') {
  if (isBlank(iso)) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return dateTimeFormat(lang).format(date);
}

const dateFormats = new Map();
function dateFormat(lang) {
  if (!dateFormats.has(lang)) {
    dateFormats.set(
      lang,
      new Intl.DateTimeFormat(intlLocale(lang), {
        timeZone: 'UTC',
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      }),
    );
  }
  return dateFormats.get(lang);
}

/** Date-only value (YYYY-MM-DD), shown as it is: no time-zone shift. */
export function formatDate(yyyyMmDd, lang = 'bn') {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(yyyyMmDd ?? ''));
  if (!match) return '';
  const [, y, m, d] = match.map(Number);
  return dateFormat(lang).format(new Date(Date.UTC(y, m - 1, d)));
}

/** "৩ ঘণ্টা আগে" / "3 hours ago". */
export function formatRelative(iso, lang = 'bn') {
  if (isBlank(iso)) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const text = formatDistanceToNow(date, {
    addSuffix: true,
    locale: lang === 'en' ? enUS : bnLocale,
  });
  return toLocaleDigits(text, lang);
}

const dhakaDayFormat = new Intl.DateTimeFormat('en-CA', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Today in Dhaka as YYYY-MM-DD. */
export function dhakaToday(now = new Date()) {
  return dhakaDayFormat.format(now);
}

// Bangladesh keeps one offset all year (UTC+6, no daylight saving).
const DHAKA_OFFSET_MS = 6 * 3600 * 1000;
const LOCAL_INPUT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** A `datetime-local` value typed as Dhaka time ("2026-12-20T09:30") -> UTC ISO instant. '' when it is not valid. */
export function dhakaInputToIso(value) {
  if (!LOCAL_INPUT.test(String(value ?? ''))) return '';
  const time = Date.parse(`${value}:00+06:00`);
  // A day that does not exist (30 February) can roll over into the next month; the round trip catches it.
  if (Number.isNaN(time) || new Date(time + DHAKA_OFFSET_MS).toISOString().slice(0, 16) !== value) return '';
  return new Date(time).toISOString();
}

/** UTC ISO instant -> `datetime-local` value in Dhaka time ("2026-12-20T09:30"). '' when blank or not valid. */
export function isoToDhakaInput(iso) {
  if (isBlank(iso)) return '';
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return '';
  return new Date(time + DHAKA_OFFSET_MS).toISOString().slice(0, 16);
}
