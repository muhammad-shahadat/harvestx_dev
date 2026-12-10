// FR-14: contact details are replaced before free text is stored. Every repetition below is bounded
// or splits on disjoint character classes, so hostile input cannot cause runaway backtracking.
export const MASK = '[hidden]';

const EMAIL = /[a-z0-9._%+-]{1,64}@[a-z0-9-]{1,63}(?:\.[a-z0-9-]{1,63}){1,5}/gi;

// A link does not end in sentence punctuation.
const LINK_TAIL = String.raw`[^\s<>"']{0,500}[^\s<>"'.,;:!?)]`;
const TOP_LEVEL = 'com|net|org|info|xyz|io|me|bd|co|app|shop|online|site|ly|link';
const URL_WITH_PREFIX = new RegExp(String.raw`(?:https?:\/\/|www\.)${LINK_TAIL}`, 'gi');
const BARE_DOMAIN = new RegExp(
  String.raw`(?<![a-z0-9.-])(?:[a-z0-9-]{1,63}\.){1,5}(?:${TOP_LEVEL})(?![a-z0-9-])(?:\/(?:${LINK_TAIL})?)?`,
  'gi',
);

// Digits, with up to three spaces or symbols between neighbours (FR-14a).
const DIGIT_RUN = /\+?\d(?:[^\p{L}\p{N}]{0,3}\d)*/gu;

// Narrow on purpose: quantities, prices and dates are normal in a listing and must survive.
const isPhoneNumber = (match) => {
  const digits = match.replace(/\D/g, '');
  return (
    /01[3-9]\d{8}/.test(digits) ||
    /^(?:880)?1[3-9]\d{8}$/.test(digits) ||
    (match.startsWith('+') && digits.length >= 8) ||
    (digits.startsWith('0') && digits.length >= 9)
  );
};

// Bengali and full-width digits become ASCII for matching only. Each is one code unit before and
// after, so positions in the two strings stay the same.
const toAsciiDigits = (text) =>
  text.replace(/[০-৯０-９]/g, (digit) => {
    const code = digit.charCodeAt(0);
    return String(code - (code >= 0xff10 ? 0xff10 : 0x09e6));
  });

// Matches against the ASCII copy and cuts the same spans out of both strings.
const hide = (state, pattern, accept = () => true) => {
  let text = '';
  let plain = '';
  let end = 0;
  let found = false;
  for (const match of state.plain.matchAll(pattern)) {
    if (!accept(match[0])) {
      continue;
    }
    text += state.text.slice(end, match.index) + MASK;
    plain += state.plain.slice(end, match.index) + MASK;
    end = match.index + match[0].length;
    found = true;
  }
  state.text = text + state.text.slice(end);
  state.plain = plain + state.plain.slice(end);
  return found;
};

export const maskText = (value) => {
  const state = { text: value, plain: toAsciiDigits(value) };
  const kinds = [];
  // Emails go first: their domain would otherwise be taken for a link.
  if (hide(state, EMAIL)) {
    kinds.push('email');
  }
  const prefixed = hide(state, URL_WITH_PREFIX);
  const bare = hide(state, BARE_DOMAIN);
  if (prefixed || bare) {
    kinds.push('url');
  }
  if (hide(state, DIGIT_RUN, isPhoneNumber)) {
    kinds.push('phone');
  }
  return { text: state.text, kinds };
};

// Masks the named text fields that are present, and reports which fields and kinds were hit.
export const maskFields = (data, fields) => {
  const masked = { ...data };
  const maskedFields = [];
  const kinds = new Set();
  for (const field of fields) {
    if (typeof data[field] !== 'string') {
      continue;
    }
    const result = maskText(data[field]);
    if (result.kinds.length > 0) {
      masked[field] = result.text;
      maskedFields.push(field);
      result.kinds.forEach((kind) => kinds.add(kind));
    }
  }
  return { data: masked, maskedFields, kinds: [...kinds] };
};
