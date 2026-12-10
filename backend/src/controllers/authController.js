import createHttpError from 'http-errors';
import { matchedData } from 'express-validator';
import {
  ACCESS_TOKEN_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  REFRESH_COOKIE_PATH,
  REFRESH_TOKEN_TTL_SECONDS,
} from '../config/auth.js';
import { withTx } from '../config/db.js';
import { env } from '../config/env.js';
import { findUserByEmail } from '../models/userModel.js';
import {
  closeSession,
  openSession,
  registerUser,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  rotateSession,
  signInWithGoogle,
  verifyEmail,
} from '../services/authService.js';
import { sendMailInBackground } from '../services/emailService.js';
import { verifyGoogleIdToken } from '../services/googleService.js';
import { hashPassword, verifyPassword } from '../utils/password.js';
import { successResponse } from '../utils/response.js';
import { signAccessToken } from '../utils/tokens.js';

const LOGIN_ERRORS = {
  INVALID_CREDENTIALS: [401, 'The email or password is wrong'],
  EMAIL_NOT_VERIFIED: [403, 'Verify your email address before logging in'],
  ACCOUNT_BANNED: [403, 'This account is banned'],
  ACCOUNT_DEACTIVATED: [403, 'This account is deactivated'],
  GOOGLE_ACCOUNT_MISMATCH: [409, 'This email is linked to a different Google account'],
};

const loginError = (code) => {
  const [status, message] = LOGIN_ERRORS[code];
  return createHttpError(status, message, { code });
};

const invalidLinkError = () =>
  createHttpError(400, 'The link is invalid or has expired', { code: 'INVALID_OR_EXPIRED_TOKEN' });

const cookieOptions = () => ({
  httpOnly: true,
  secure: true,
  sameSite: env.cookieSameSite,
  path: REFRESH_COOKIE_PATH,
});

// cookie-parser can turn a crafted value into an object, so accept strings only.
const readRefreshToken = (req) => {
  const value = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value ? value : null;
};

const readDevice = (req) => ({
  userAgent: req.get('user-agent')?.slice(0, 255) ?? null,
  ip: req.ip ?? null,
});

// mobile_number is left out on purpose (FR-1f).
const toSessionUser = (user) => ({
  id: user.id,
  email: user.email,
  full_name: user.full_name,
  role: user.role,
  account_status: user.account_status,
  preferred_language: user.preferred_language,
});

const sendSession = (res, { user, refreshToken }, message, status) => {
  res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
    ...cookieOptions(),
    maxAge: REFRESH_TOKEN_TTL_SECONDS * 1000,
  });
  successResponse(res, {
    status,
    message,
    payload: {
      access_token: signAccessToken(user.id),
      token_type: 'Bearer',
      expires_in: ACCESS_TOKEN_TTL_SECONDS,
      user: toSessionUser(user),
    },
  });
};

export const handleRegister = async (req, res) => {
  const data = matchedData(req);
  // Hashed for every request, so a taken address takes as long as a new one.
  const passwordHash = await hashPassword(data.password);

  const mail = await withTx((client) =>
    registerUser(client, {
      email: data.email,
      passwordHash,
      fullName: data.full_name,
      mobileNumber: data.mobile_number ?? null,
      preferredLanguage: data.preferred_language ?? 'bn',
    }),
  );
  sendMailInBackground(mail);

  successResponse(res, { status: 201, message: 'Check your email to continue' });
};

export const handleVerifyEmail = async (req, res) => {
  const { token } = matchedData(req);
  if (!(await withTx((client) => verifyEmail(client, token)))) {
    throw invalidLinkError();
  }
  successResponse(res, { message: 'Email verified' });
};

export const handleResendVerification = async (req, res) => {
  const { email } = matchedData(req);
  sendMailInBackground(await withTx((client) => resendVerification(client, email)));
  successResponse(res, {
    message: 'If the address is awaiting verification, an email is on its way',
  });
};

export const handleForgotPassword = async (req, res) => {
  const { email } = matchedData(req);
  sendMailInBackground(await withTx((client) => requestPasswordReset(client, email)));
  successResponse(res, { message: 'If the address has an account, an email is on its way' });
};

export const handleResetPassword = async (req, res) => {
  const { token, password } = matchedData(req);
  const passwordHash = await hashPassword(password);

  if (!(await withTx((client) => resetPassword(client, token, passwordHash)))) {
    throw invalidLinkError();
  }
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
  successResponse(res, { message: 'Password changed. Log in again' });
};

export const handleLogin = async (req, res) => {
  const { email, password } = matchedData(req);

  const found = await withTx((client) => findUserByEmail(client, email));
  // Account state is revealed only to someone who knows the password.
  if (!(await verifyPassword(password, found?.password_hash))) {
    throw loginError('INVALID_CREDENTIALS');
  }

  const result = await withTx((client) =>
    openSession(client, {
      userId: found.id,
      checkedHash: found.password_hash,
      device: readDevice(req),
    }),
  );
  if (result.refusal) {
    throw loginError(result.refusal);
  }
  sendSession(res, result, 'Logged in');
};

// full_name is required, limited to 100 characters and free of control characters, as at
// registration. Google's name claim promises none of that and may be absent.
const toFullName = ({ name, email }) => {
  const cleaned = [...name.replace(/\p{Cc}/gu, '').trim()].slice(0, 100).join('').trim();
  return cleaned || email.split('@')[0].slice(0, 100);
};

export const handleGoogleSignIn = async (req, res) => {
  const data = matchedData(req);
  const claims = await verifyGoogleIdToken(data.id_token);

  const result = await withTx((client) =>
    signInWithGoogle(client, {
      identity: { sub: claims.sub, email: claims.email, fullName: toFullName(claims) },
      preferredLanguage: data.preferred_language ?? 'bn',
      device: readDevice(req),
    }),
  );
  if (result.refusal) {
    throw loginError(result.refusal);
  }
  sendSession(res, result, 'Logged in', result.isNewUser ? 201 : 200);
};

export const handleRefresh = async (req, res) => {
  const refreshToken = readRefreshToken(req);
  const result =
    refreshToken &&
    (await withTx((client) => rotateSession(client, { refreshToken, device: readDevice(req) })));

  if (!result) {
    // The cookie is not cleared: when two tabs refresh at once, the losing response would
    // otherwise delete the cookie the winning one has just set.
    throw createHttpError(401, 'Log in again', { code: 'INVALID_REFRESH_TOKEN' });
  }
  sendSession(res, result, 'Session refreshed');
};

export const handleLogout = async (req, res) => {
  const refreshToken = readRefreshToken(req);
  if (refreshToken) {
    await withTx((client) => closeSession(client, refreshToken));
  }
  res.clearCookie(REFRESH_COOKIE_NAME, cookieOptions());
  successResponse(res, { message: 'Logged out' });
};
