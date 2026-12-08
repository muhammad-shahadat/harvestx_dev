import { describe, expect, it } from 'vitest';
import {
  dhakaInputToIso,
  dhakaToday,
  formatDate,
  formatDateTime,
  formatMoney,
  formatPricePerUnit,
  formatQuantity,
  formatRelative,
  isoToDhakaInput,
  pickName,
  toLocaleDigits,
} from './format';

const kg = { name_bn: 'কেজি', name_en: 'kg' };

describe('formatMoney', () => {
  it('formats in Bengali and English', () => {
    expect(formatMoney('1250.5', 'bn')).toBe('৳১,২৫০.৫০');
    expect(formatMoney('1250.5', 'en')).toBe('৳1,250.50');
  });
  it('keeps trailing zeros', () => {
    expect(formatMoney('0.10', 'bn')).toBe('৳০.১০');
    expect(formatMoney('0.10', 'en')).toBe('৳0.10');
  });
  it('handles large values without float error', () => {
    expect(formatMoney('9007199254740993.10', 'en')).toBe('৳9,007,199,254,740,993.10');
    expect(formatMoney('123456789012.30', 'en')).toBe('৳123,456,789,012.30');
    expect(formatMoney('1234567.00', 'bn')).toBe('৳১২,৩৪,৫৬৭.০০');
  });
  it('returns empty text for missing values', () => {
    expect(formatMoney(null, 'bn')).toBe('');
    expect(formatMoney('', 'en')).toBe('');
  });
});

describe('formatQuantity and formatPricePerUnit', () => {
  it('shows the unit name for the language', () => {
    expect(formatQuantity('120.000', kg, 'bn')).toBe('১২০ কেজি');
    expect(formatQuantity('120.500', kg, 'en')).toBe('120.5 kg');
  });
  it('accepts a plain unit string', () => {
    expect(formatQuantity('3', 'pcs', 'en')).toBe('3 pcs');
  });
  it('formats price per unit', () => {
    expect(formatPricePerUnit('45.00', kg, 'bn')).toBe('৳৪৫ / কেজি');
    expect(formatPricePerUnit('45.5', kg, 'en')).toBe('৳45.50 / kg');
  });
});

describe('dates', () => {
  it('shows a UTC instant in Dhaka time across midnight', () => {
    // 20:30 UTC on 7 Dec is 02:30 on 8 Dec in Dhaka (UTC+6).
    expect(formatDateTime('2026-12-07T20:30:00Z', 'en')).toMatch(/^Dec 8, 2026.*2:30\s?AM$/);
    expect(formatDateTime('2026-12-07T20:30:00Z', 'bn')).toMatch(/^৮ .*২০২৬.*২:৩০/);
  });
  it('does not shift date-only values', () => {
    expect(formatDate('2026-12-08', 'en')).toBe('Dec 8, 2026');
    expect(formatDate('2026-12-08', 'bn')).toMatch(/^৮ .*২০২৬$/);
    expect(formatDate('2026-01-01', 'en')).toBe('Jan 1, 2026');
  });
  it('dhakaToday at 23:30 UTC is already the next day', () => {
    expect(dhakaToday(new Date('2026-12-07T23:30:00Z'))).toBe('2026-12-08');
    expect(dhakaToday(new Date('2026-12-07T17:59:00Z'))).toBe('2026-12-07');
  });
  it('formats relative time with language digits', () => {
    const threeHoursAgo = new Date(Date.now() - 3 * 3600 * 1000).toISOString();
    expect(formatRelative(threeHoursAgo, 'en')).toBe('about 3 hours ago');
    expect(formatRelative(threeHoursAgo, 'bn')).toMatch(/৩/);
    expect(formatRelative(threeHoursAgo, 'bn')).not.toMatch(/[0-9]/);
  });
  it('returns empty text for invalid input', () => {
    expect(formatDateTime('nope', 'en')).toBe('');
    expect(formatDate('nope', 'en')).toBe('');
    expect(formatRelative(null, 'en')).toBe('');
  });
});

describe('pickName', () => {
  const crop = { name_bn: 'ধান', name_en: 'Rice' };
  it('uses the language name', () => {
    expect(pickName(crop, 'bn')).toBe('ধান');
    expect(pickName(crop, 'en')).toBe('Rice');
  });
  it('falls back to the other language', () => {
    expect(pickName({ name_bn: 'ধান', name_en: null }, 'en')).toBe('ধান');
    expect(pickName({ name_bn: '', name_en: 'Rice' }, 'bn')).toBe('Rice');
    expect(pickName(null, 'bn')).toBe('');
  });
});

describe('toLocaleDigits', () => {
  it('converts digits only for Bengali', () => {
    expect(toLocaleDigits('12 kg 05', 'bn')).toBe('১২ kg ০৫');
    expect(toLocaleDigits(12, 'en')).toBe('12');
  });
});

describe('Dhaka date-time inputs', () => {
  it('reads a typed Dhaka time as the UTC instant six hours earlier', () => {
    expect(dhakaInputToIso('2026-12-20T09:30')).toBe('2026-12-20T03:30:00.000Z');
    expect(dhakaInputToIso('2026-12-20T02:00')).toBe('2026-12-19T20:00:00.000Z');
  });
  it('turns an instant back into the Dhaka value for the input', () => {
    expect(isoToDhakaInput('2026-12-19T20:00:00Z')).toBe('2026-12-20T02:00');
  });
  it('gives an empty text for anything that is not a date and time', () => {
    expect(dhakaInputToIso('')).toBe('');
    expect(dhakaInputToIso('2026-12-20')).toBe('');
    expect(dhakaInputToIso('2026-02-30T10:00')).toBe('');
    expect(isoToDhakaInput(null)).toBe('');
    expect(isoToDhakaInput('nope')).toBe('');
  });
});
