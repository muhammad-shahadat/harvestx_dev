// Money, rates and quantities arrive and leave as text, so they never pass through a JS float.
// These compare and check that text without converting it to a number.
const MAX_LENGTH = 24;

// Both arguments must already be plain non-negative decimal text, such as "12.50".
export const compareDecimal = (a, b) => {
  const [aInt, aFrac = ''] = a.split('.');
  const [bInt, bFrac = ''] = b.split('.');
  if (aInt.length !== bInt.length) {
    return aInt.length > bInt.length ? 1 : -1;
  }
  if (aInt !== bInt) {
    return aInt > bInt ? 1 : -1;
  }
  const length = Math.max(aFrac.length, bFrac.length);
  const x = aFrac.padEnd(length, '0');
  const y = bFrac.padEnd(length, '0');
  if (x === y) {
    return 0;
  }
  return x > y ? 1 : -1;
};

// No sign, exponent or leading zeros, and at most `scale` decimal places. `min` and `max` are
// text too, and both are included.
export const isDecimalText = (value, { scale = 0, min = null, max = null } = {}) => {
  if (typeof value !== 'string' || value.length > MAX_LENGTH) {
    return false;
  }
  const pattern =
    scale > 0
      ? new RegExp(`^(0|[1-9][0-9]*)(\\.[0-9]{1,${scale}})?$`)
      : /^(0|[1-9][0-9]*)$/;
  if (!pattern.test(value)) {
    return false;
  }
  return (
    (min === null || compareDecimal(value, min) >= 0) &&
    (max === null || compareDecimal(value, max) <= 0)
  );
};

export const describeDecimal = (label, { scale = 0, min = null, max = null }) => {
  const kind = scale > 0 ? `a number with at most ${scale} decimal places` : 'a whole number';
  const range = [min !== null && `at least ${min}`, max !== null && `at most ${max}`]
    .filter(Boolean)
    .join(' and ');
  return `${label} must be text holding ${kind}${range ? `, ${range}` : ''}`;
};

// numeric(14,2)
export const MONEY_MAX = '999999999999.99';
