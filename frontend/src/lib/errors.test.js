import { describe, expect, it, vi } from 'vitest';
import i18n from '@/i18n';
import { ApiError, applyFieldErrors, errorScreen, getErrorMessage, SCREEN } from '@/lib/errors';
import bn from '@/i18n/bn.json';
import en from '@/i18n/en.json';

const e = (status, code) => new ApiError({ status, code, message: 'server text' });

describe('errorScreen: every row of the table', () => {
  const rows = [
    [401, 'UNAUTHENTICATED', SCREEN.LOGIN],
    [401, 'INVALID_CREDENTIALS', SCREEN.FORM_MESSAGE],
    [401, 'INVALID_REFRESH_TOKEN', SCREEN.LOGIN],
    [403, 'EMAIL_NOT_VERIFIED', SCREEN.VERIFY_EMAIL],
    [403, 'ACCOUNT_BANNED', SCREEN.FORM_MESSAGE],
    [403, 'ACCOUNT_DEACTIVATED', SCREEN.FORM_MESSAGE],
    [403, 'ACCOUNT_SUSPENDED', SCREEN.SUSPENDED],
    [403, 'FORBIDDEN', SCREEN.FORBIDDEN],
    [403, 'ORIGIN_NOT_ALLOWED', SCREEN.ORIGIN_NOT_ALLOWED],
    [404, 'ORDER_NOT_FOUND', SCREEN.NOT_FOUND],
    [404, 'NOT_FOUND', SCREEN.NOT_FOUND],
    [409, 'GOOGLE_ACCOUNT_MISMATCH', SCREEN.FORM_MESSAGE],
    [409, 'STOCK_UNAVAILABLE', SCREEN.CONFLICT_REFETCH],
    [409, 'LISTING_NOT_AVAILABLE', SCREEN.CONFLICT_REFETCH],
    [409, 'SOME_OTHER_CONFLICT', SCREEN.CONFLICT_REFETCH],
    [409, 'PAYMENT_IN_PROGRESS', SCREEN.RESUME_CHECKOUT],
    [409, 'POLICY_VERSION_MISMATCH', SCREEN.REREAD_POLICIES],
    [409, 'PAYMENT_MISMATCH', SCREEN.PAYMENT_MISMATCH],
    [409, 'CONCURRENT_UPDATE', SCREEN.CONCURRENT_UPDATE],
    [422, 'VALIDATION_FAILED', SCREEN.FIELD_ERRORS],
    [422, 'REPORT_TOO_LARGE', SCREEN.SHORTER_RANGE],
    [429, 'RATE_LIMITED', SCREEN.RATE_LIMITED],
    [503, 'PAYMENT_GATEWAY_UNAVAILABLE', SCREEN.PAYMENT_UNAVAILABLE],
    [503, 'PAYMENT_GATEWAY_OFF', SCREEN.PAYMENT_UNAVAILABLE],
    [500, 'INTERNAL_ERROR', SCREEN.ERROR_STATE],
    [503, 'SERVICE_UNAVAILABLE', SCREEN.ERROR_STATE],
    [0, 'NETWORK_ERROR', SCREEN.ERROR_STATE],
  ];
  it.each(rows)('%i %s', (status, code, screen) => {
    expect(errorScreen(e(status, code))).toBe(screen);
  });
});

describe('getErrorMessage', () => {
  const t = i18n.getFixedT('en');
  it('prefers errors.<code>, then the server message, then a generic text', () => {
    expect(getErrorMessage(e(403, 'ACCOUNT_BANNED'), t)).toBe(en.errors.ACCOUNT_BANNED);
    expect(getErrorMessage(e(400, 'SOMETHING_NEW'), t)).toBe('server text');
    expect(getErrorMessage(e(500, 'SOMETHING_NEW'), t)).toBe(en.errors.generic);
    expect(getErrorMessage(e(404, 'ORDER_NOT_FOUND'), t)).toBe(en.errors.NOT_FOUND);
    expect(getErrorMessage(e(0, 'NETWORK_ERROR'), t)).toBe(en.errors.network);
    expect(getErrorMessage(new Error('x'), t)).toBe(en.errors.generic);
  });
  it('has Bengali and English text for every code in the table', () => {
    const codes = [
      'UNAUTHENTICATED', 'INVALID_CREDENTIALS', 'INVALID_REFRESH_TOKEN', 'EMAIL_NOT_VERIFIED', 'ACCOUNT_BANNED',
      'ACCOUNT_DEACTIVATED', 'ACCOUNT_SUSPENDED', 'FORBIDDEN', 'ORIGIN_NOT_ALLOWED', 'NOT_FOUND',
      'GOOGLE_ACCOUNT_MISMATCH', 'STOCK_UNAVAILABLE', 'LISTING_NOT_AVAILABLE', 'PAYMENT_IN_PROGRESS',
      'POLICY_VERSION_MISMATCH', 'PAYMENT_MISMATCH', 'CONCURRENT_UPDATE', 'VALIDATION_FAILED', 'REPORT_TOO_LARGE',
      'RATE_LIMITED', 'PAYMENT_GATEWAY_UNAVAILABLE', 'PAYMENT_GATEWAY_OFF', 'NETWORK_ERROR', 'generic',
    ];
    for (const code of codes) {
      expect(en.errors[code], `en ${code}`).toBeTruthy();
      expect(bn.errors[code], `bn ${code}`).toBeTruthy();
    }
  });
});

describe('applyFieldErrors', () => {
  it('maps 422 errors onto form fields', () => {
    const setError = vi.fn();
    const err = new ApiError({
      status: 422,
      code: 'VALIDATION_FAILED',
      errors: [
        { field: 'email', message: 'Bad email' },
        { field: 'unknown', message: 'Odd' },
        { message: 'No field' },
      ],
    });
    expect(applyFieldErrors(err, setError, ['email', 'password'])).toBe(true);
    expect(setError).toHaveBeenCalledWith('email', { type: 'server', message: 'Bad email' });
    expect(setError).toHaveBeenCalledWith('root.server', { type: 'server', message: 'Odd' });
    expect(setError).toHaveBeenCalledWith('root.server', { type: 'server', message: 'No field' });
  });
  it('returns false when there is nothing to apply', () => {
    expect(applyFieldErrors(e(404, 'NOT_FOUND'), vi.fn())).toBe(false);
  });
});
