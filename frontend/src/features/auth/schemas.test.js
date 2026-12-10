import { describe, expect, it } from 'vitest';
import { loginSchema, passwordStrength, registerSchema, safeNext } from '@/features/auth/schemas';

const valid = {
  full_name: 'Rahim Uddin',
  email: 'rahim@example.com',
  mobile_number: '01712345678',
  password: 'abcd1234',
  confirm_password: 'abcd1234',
  terms: true,
};
const firstMessage = (result, path) => result.error.issues.find((i) => i.path.join('.') === path)?.message;

describe('auth schemas', () => {
  it('accepts a valid registration', () => {
    expect(registerSchema.safeParse(valid).success).toBe(true);
  });

  it('rejects a short password, a mismatch, a bad mobile and unticked terms', () => {
    expect(firstMessage(registerSchema.safeParse({ ...valid, password: 'abc', confirm_password: 'abc' }), 'password')).toBe('validation.passwordMin');
    expect(firstMessage(registerSchema.safeParse({ ...valid, confirm_password: 'other1234' }), 'confirm_password')).toBe('validation.passwordMatch');
    expect(firstMessage(registerSchema.safeParse({ ...valid, mobile_number: '12345' }), 'mobile_number')).toBe('validation.mobile');
    expect(firstMessage(registerSchema.safeParse({ ...valid, terms: false }), 'terms')).toBe('validation.termsRequired');
  });

  it('login needs an email shape and a password', () => {
    const result = loginSchema.safeParse({ email: 'nope', password: '' });
    expect(firstMessage(result, 'email')).toBe('validation.email');
    expect(firstMessage(result, 'password')).toBe('validation.required');
  });

  it('rates password strength as a hint', () => {
    expect(passwordStrength('')).toBe(0);
    expect(passwordStrength('abc')).toBe(1);
    expect(passwordStrength('abcd1234')).toBe(2);
    expect(passwordStrength('Abcd1234!xyz')).toBe(3);
  });

  it('safeNext keeps only paths on this site', () => {
    expect(safeNext('/orders?page=2')).toBe('/orders?page=2');
    expect(safeNext('//evil.com')).toBeNull();
    expect(safeNext('https://evil.com')).toBeNull();
    expect(safeNext('/login')).toBeNull();
    expect(safeNext(null)).toBeNull();
  });
});
