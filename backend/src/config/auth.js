// Security lifetimes, not business periods: the seed defines no business setting for them.
export const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
export const REFRESH_TOKEN_TTL_SECONDS = 30 * 24 * 60 * 60;
export const EMAIL_VERIFY_TTL_SECONDS = 24 * 60 * 60;
export const PASSWORD_RESET_TTL_SECONDS = 60 * 60;
// A new staff member may not read their mail within the hour.
export const STAFF_INVITE_TTL_SECONDS = 72 * 60 * 60;

// Two tabs can refresh with the same cookie at once; that is not theft.
export const REFRESH_REUSE_GRACE_SECONDS = 10;

export const JWT_ALGORITHM = 'HS256';
export const BCRYPT_COST = 12;
export const PASSWORD_MIN_LENGTH = 8;
// bcrypt silently ignores everything after 72 bytes.
export const PASSWORD_MAX_BYTES = 72;

export const REFRESH_COOKIE_NAME = 'refresh_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
