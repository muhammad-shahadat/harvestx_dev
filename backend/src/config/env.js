import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const NODE_ENVS = ['development', 'test', 'production'];

const parseUrl = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

// Pure, so the rules can be tested without touching the real environment.
// Messages name the variable and never echo its value, which may be a secret.
export const parseEnv = (source) => {
  const errors = [];

  const nodeEnv = source.NODE_ENV || 'development';
  if (!NODE_ENVS.includes(nodeEnv)) {
    errors.push(`NODE_ENV must be one of: ${NODE_ENVS.join(', ')}`);
  }

  const portText = source.PORT || '3000';
  const port = Number(portText);
  if (!/^\d+$/.test(portText) || port < 1 || port > 65535) {
    errors.push('PORT must be a whole number from 1 to 65535');
  }

  const databaseUrl = source.DATABASE_URL;
  if (!databaseUrl) {
    errors.push('DATABASE_URL is required');
  } else if (!['postgres:', 'postgresql:'].includes(parseUrl(databaseUrl)?.protocol)) {
    errors.push('DATABASE_URL must be a postgresql:// connection string');
  }

  const corsOrigins = (source.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  // An exact origin only: "*" or a trailing path would silently never match, or match too much.
  if (corsOrigins.some((origin) => parseUrl(origin)?.origin !== origin)) {
    errors.push('CORS_ORIGINS must be a comma-separated list of origins such as https://example.com');
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment:\n- ${errors.join('\n- ')}`);
  }

  return Object.freeze({ nodeEnv, port, databaseUrl, corsOrigins: Object.freeze(corsOrigins) });
};

// Resolved from this file so the working directory does not matter.
dotenv.config({ path: fileURLToPath(new URL('../../.env', import.meta.url)), quiet: true });

const loadEnv = () => {
  try {
    return parseEnv(process.env);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
};

export const env = loadEnv();
