/** Error thrown by the API client for every failed request. `status` 0 means no response (network, timeout). */
export class ApiError extends Error {
  constructor({ status = 0, code = 'ERROR', message = '', errors = [] } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.errors = Array.isArray(errors) ? errors : [];
  }
}

export const NETWORK_ERROR = 'NETWORK_ERROR';

export const isApiError = (err) => err instanceof ApiError;
export const isNetworkError = (err) => isApiError(err) && err.status === 0;

function translated(t, key) {
  const text = t(key, { defaultValue: '' });
  return text && text !== key ? text : null;
}

/** Text for an error: `errors.<code>`, else the server message, else a generic text. */
export function getErrorMessage(err, t) {
  if (!isApiError(err)) return t('errors.generic');
  if (err.status === 0) return t('errors.network');
  const byCode = translated(t, `errors.${err.code}`);
  if (byCode) return byCode;
  if (err.code?.endsWith('_NOT_FOUND')) {
    const notFound = translated(t, 'errors.NOT_FOUND');
    if (notFound) return notFound;
  }
  // 5xx messages are fixed English text from the server: use the translated generic one instead.
  if (err.status < 500 && err.message) return err.message;
  return t('errors.generic');
}

/**
 * Puts 422 `errors[]` on a react-hook-form form. A field that is not in `knownFields` (when given),
 * or an entry with no field, goes to `root.server` so the form can show it as an alert.
 * Returns true when anything was set.
 */
export function applyFieldErrors(err, setError, knownFields) {
  if (!isApiError(err) || err.errors.length === 0) return false;
  for (const item of err.errors) {
    const known = item.field && (!knownFields || knownFields.includes(item.field));
    setError(known ? item.field : 'root.server', { type: 'server', message: item.message });
  }
  return true;
}

/** Which screen or reaction applies to an error. The table is in frontend/CLAUDE.md. */
export const SCREEN = Object.freeze({
  LOGIN: 'login',
  FORM_MESSAGE: 'formMessage',
  VERIFY_EMAIL: 'verifyEmail',
  SUSPENDED: 'suspended',
  FORBIDDEN: 'forbidden',
  ORIGIN_NOT_ALLOWED: 'originNotAllowed',
  NOT_FOUND: 'notFound',
  CONFLICT_REFETCH: 'conflictRefetch',
  RESUME_CHECKOUT: 'resumeCheckout',
  REREAD_POLICIES: 'rereadPolicies',
  PAYMENT_MISMATCH: 'paymentMismatch',
  CONCURRENT_UPDATE: 'concurrentUpdate',
  FIELD_ERRORS: 'fieldErrors',
  SHORTER_RANGE: 'shorterRange',
  RATE_LIMITED: 'rateLimited',
  PAYMENT_UNAVAILABLE: 'paymentUnavailable',
  ERROR_STATE: 'errorState',
  TOAST: 'toast',
});

const BY_CODE = {
  INVALID_CREDENTIALS: SCREEN.FORM_MESSAGE,
  INVALID_REFRESH_TOKEN: SCREEN.LOGIN,
  EMAIL_NOT_VERIFIED: SCREEN.VERIFY_EMAIL,
  ACCOUNT_BANNED: SCREEN.FORM_MESSAGE,
  ACCOUNT_DEACTIVATED: SCREEN.FORM_MESSAGE,
  ACCOUNT_SUSPENDED: SCREEN.SUSPENDED,
  ORIGIN_NOT_ALLOWED: SCREEN.ORIGIN_NOT_ALLOWED,
  GOOGLE_ACCOUNT_MISMATCH: SCREEN.FORM_MESSAGE,
  PAYMENT_IN_PROGRESS: SCREEN.RESUME_CHECKOUT,
  POLICY_VERSION_MISMATCH: SCREEN.REREAD_POLICIES,
  PAYMENT_MISMATCH: SCREEN.PAYMENT_MISMATCH,
  CONCURRENT_UPDATE: SCREEN.CONCURRENT_UPDATE,
  VALIDATION_FAILED: SCREEN.FIELD_ERRORS,
  REPORT_TOO_LARGE: SCREEN.SHORTER_RANGE,
  RATE_LIMITED: SCREEN.RATE_LIMITED,
  PAYMENT_GATEWAY_UNAVAILABLE: SCREEN.PAYMENT_UNAVAILABLE,
  PAYMENT_GATEWAY_OFF: SCREEN.PAYMENT_UNAVAILABLE,
};

export function errorScreen(err) {
  if (!isApiError(err) || err.status === 0) return SCREEN.ERROR_STATE;
  if (BY_CODE[err.code]) return BY_CODE[err.code];
  const { status } = err;
  if (status === 401) return SCREEN.LOGIN;
  if (status === 403) return SCREEN.FORBIDDEN;
  if (status === 404) return SCREEN.NOT_FOUND;
  if (status === 409) return SCREEN.CONFLICT_REFETCH;
  if (status === 422) return SCREEN.TOAST;
  if (status === 429) return SCREEN.RATE_LIMITED;
  if (status >= 500) return SCREEN.ERROR_STATE;
  return SCREEN.TOAST;
}
