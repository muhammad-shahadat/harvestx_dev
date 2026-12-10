import { z } from 'zod';

// Messages are i18n keys; the form field translates them. Rules mirror backend/src/validators/authValidator.js.
export const PASSWORD_MIN_LENGTH = 8;
const PASSWORD_MAX_BYTES = 72;
const MOBILE_NUMBER = /^(\+?88)?01[3-9]\d{8}$/;

const email = z
  .string()
  .trim()
  .min(1, 'validation.required')
  .max(254, 'validation.emailTooLong')
  .regex(/^[^\s@]+@[^\s@]+\.[^\s@]+$/, 'validation.email');

const withinBcryptLimit = (value) => new TextEncoder().encode(value).length <= PASSWORD_MAX_BYTES;

const newPassword = z
  .string()
  .min(1, 'validation.required')
  .min(PASSWORD_MIN_LENGTH, 'validation.passwordMin')
  .refine(withinBcryptLimit, 'validation.passwordMax');

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'validation.required'),
});

export const emailOnlySchema = z.object({ email });

export const registerSchema = z
  .object({
    full_name: z.string().trim().min(1, 'validation.required').max(100, 'validation.nameTooLong'),
    email,
    mobile_number: z
      .string()
      .trim()
      .min(1, 'validation.required')
      .regex(MOBILE_NUMBER, 'validation.mobile'),
    password: newPassword,
    confirm_password: z.string().min(1, 'validation.required'),
    terms: z.boolean().refine((value) => value === true, 'validation.termsRequired'),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ['confirm_password'],
    message: 'validation.passwordMatch',
  });

export const resetPasswordSchema = z
  .object({
    password: newPassword,
    confirm_password: z.string().min(1, 'validation.required'),
  })
  .refine((data) => data.password === data.confirm_password, {
    path: ['confirm_password'],
    message: 'validation.passwordMatch',
  });

/** 0 = empty, 1 = weak, 2 = fair, 3 = strong. Only a hint: the server checks the real rule. */
export function passwordStrength(password = '') {
  if (!password) return 0;
  if (password.length < PASSWORD_MIN_LENGTH) return 1;
  const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^A-Za-z0-9]/].filter((re) => re.test(password)).length;
  if (password.length >= 12 && kinds >= 3) return 3;
  return kinds >= 2 ? 2 : 1;
}

/** `next` from the login URL, only when it is a path on this site (no `//host`, no scheme). */
export function safeNext(next) {
  if (typeof next !== 'string' || !next.startsWith('/') || next.startsWith('//') || next.startsWith('/\\')) return null;
  if (next === '/login' || next.startsWith('/login?')) return null;
  return next;
}
