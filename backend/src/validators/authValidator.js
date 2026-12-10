import { body } from 'express-validator';
import { PASSWORD_MAX_BYTES, PASSWORD_MIN_LENGTH } from '../config/auth.js';
import { isWithinBcryptLimit } from '../utils/password.js';
import { fullName, mobileNumber, preferredLanguage } from './commonFields.js';

// isString comes first everywhere: later validators would accept arrays element by element.
const email = () =>
  body('email')
    .isString()
    .withMessage('Email is required')
    .bail()
    .trim()
    .isLength({ max: 254 })
    .withMessage('Email is too long')
    .bail()
    .isEmail()
    .withMessage('Enter a valid email address')
    .toLowerCase();

const password = () =>
  body('password')
    .isString()
    .withMessage('Password is required')
    .bail()
    .notEmpty()
    .withMessage('Password is required')
    .bail()
    .custom(isWithinBcryptLimit)
    .withMessage(`Password must be at most ${PASSWORD_MAX_BYTES} bytes`)
    .bail();

const newPassword = () =>
  password()
    .isLength({ min: PASSWORD_MIN_LENGTH })
    .withMessage(`Password must be at least ${PASSWORD_MIN_LENGTH} characters`);

const token = () =>
  body('token')
    .isString()
    .withMessage('Token is required')
    .bail()
    .matches(/^[A-Za-z0-9_-]{43}$/)
    .withMessage('Token has the wrong format');

// The first-admin script applies the same rules as registration.
export const accountFields = () => [email(), fullName(), newPassword()];
export const staffEmail = email;

export const googleValidator = [
  body('id_token')
    .isString()
    .withMessage('Google ID token is required')
    .bail()
    .isLength({ max: 4096 })
    .withMessage('Google ID token is too long')
    .bail()
    .matches(/^[\w-]+\.[\w-]+\.[\w-]+$/)
    .withMessage('Google ID token has the wrong format'),
  preferredLanguage(),
];

export const registerValidator = [
  email(),
  newPassword(),
  fullName(),
  mobileNumber(),
  preferredLanguage(),
];

export const emailOnlyValidator = [email()];
export const loginValidator = [email(), password()];
export const verifyEmailValidator = [token()];
export const resetPasswordValidator = [token(), newPassword()];
