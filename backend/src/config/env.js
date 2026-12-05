import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const NODE_ENVS = ['development', 'test', 'production'];
const SAME_SITE_VALUES = ['strict', 'lax', 'none'];
// API_PLAN decision 3: no provider is chosen yet. `off` refuses every payment; `fake` is an
// in-process stand-in that takes no money and calls nothing outside this server.
const PAYMENT_GATEWAYS = ['off', 'fake'];
const BOOLEAN_TEXT = { '': false, false: false, true: true };
const REQUIRED_MAIL = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'MAIL_FROM'];
const MIN_SECRET_LENGTH = 32;
const ENCRYPTION_KEY_BYTES = 32;
const FOLDER_PATH = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*$/;

const parseUrl = (value) => {
  try {
    return new URL(value);
  } catch {
    return null;
  }
};

const isPostgresUrl = (value) => ['postgres:', 'postgresql:'].includes(parseUrl(value)?.protocol);

// Different user names or query strings can still reach the same database.
const isSameDatabase = (first, second) => {
  const target = (value) => {
    const url = parseUrl(value);
    return url ? `${url.hostname.toLowerCase()}:${url.port || '5432'}${url.pathname}` : value;
  };
  return target(first) === target(second);
};

// cloudinary://<api_key>:<api_secret>@<cloud_name>
const parseCloudinaryUrl = (value) => {
  const url = parseUrl(value);
  if (url?.protocol !== 'cloudinary:' || !url.username || !url.password || !url.hostname) {
    return null;
  }
  return {
    cloudName: url.hostname,
    apiKey: decodeURIComponent(url.username),
    apiSecret: decodeURIComponent(url.password),
  };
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

  // Tests write rows that can never be deleted, so under test DATABASE_URL is never connected to.
  const databaseName = nodeEnv === 'test' ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
  const databaseUrl = source[databaseName];
  if (!databaseUrl) {
    errors.push(`${databaseName} is required`);
  } else if (!isPostgresUrl(databaseUrl)) {
    errors.push(`${databaseName} must be a postgresql:// connection string`);
  } else if (
    nodeEnv === 'test' &&
    source.DATABASE_URL &&
    isSameDatabase(databaseUrl, source.DATABASE_URL)
  ) {
    errors.push('TEST_DATABASE_URL must not point to the same database as DATABASE_URL');
  }

  const corsOrigins = (source.CORS_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
  // An exact origin only: "*" or a trailing path would silently never match, or match too much.
  if (corsOrigins.some((origin) => parseUrl(origin)?.origin !== origin)) {
    errors.push('CORS_ORIGINS must be a comma-separated list of origins such as https://example.com');
  }

  const jwtAccessSecret = source.JWT_ACCESS_SECRET;
  if (!jwtAccessSecret || jwtAccessSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`JWT_ACCESS_SECRET is required and must be at least ${MIN_SECRET_LENGTH} characters`);
  }

  // Public, but ID tokens are checked against it, so there is no usable default.
  if (!source.GOOGLE_CLIENT_ID) {
    errors.push('GOOGLE_CLIENT_ID is required');
  }

  for (const name of REQUIRED_MAIL) {
    if (!source[name]) {
      errors.push(`${name} is required`);
    }
  }

  const smtpPortText = source.SMTP_PORT || '587';
  const smtpPort = Number(smtpPortText);
  if (!/^\d+$/.test(smtpPortText) || smtpPort < 1 || smtpPort > 65535) {
    errors.push('SMTP_PORT must be a whole number from 1 to 65535');
  }

  // Email links are built from this, so a query or fragment would corrupt them.
  const appUrl = parseUrl(source.APP_URL);
  if (!['http:', 'https:'].includes(appUrl?.protocol) || appUrl.search || appUrl.hash) {
    errors.push('APP_URL is required and must be an http(s) URL without a query or fragment');
  }

  const cookieSameSite = source.COOKIE_SAMESITE || 'strict';
  if (!SAME_SITE_VALUES.includes(cookieSameSite)) {
    errors.push(`COOKIE_SAMESITE must be one of: ${SAME_SITE_VALUES.join(', ')}`);
  }

  const trustProxyText = source.TRUST_PROXY || '0';
  if (!/^\d$/.test(trustProxyText)) {
    errors.push('TRUST_PROXY must be the number of proxies in front of the server, 0 to 9');
  }

  const cloudinary = parseCloudinaryUrl(source.CLOUDINARY_URL);
  if (!cloudinary) {
    errors.push('CLOUDINARY_URL is required, as cloudinary://key:secret@cloud_name');
  }

  const cloudinaryFolder = source.CLOUDINARY_FOLDER_NAME;
  if (!FOLDER_PATH.test(cloudinaryFolder ?? '')) {
    errors.push('CLOUDINARY_FOLDER_NAME is required: letters, digits, "_" and "-", split by "/"');
  }

  // Buffer.from skips characters that are not base64, so the text is compared after decoding.
  const keyText = source.FIELD_ENCRYPTION_KEY ?? '';
  const fieldEncryptionKey = Buffer.from(keyText, 'base64');
  if (
    fieldEncryptionKey.length !== ENCRYPTION_KEY_BYTES ||
    fieldEncryptionKey.toString('base64') !== keyText
  ) {
    errors.push(`FIELD_ENCRYPTION_KEY is required: ${ENCRYPTION_KEY_BYTES} random bytes in base64`);
  }

  // A typo such as "yes" must not quietly mean "no", so only these spellings are accepted.
  const allowFakeText = source.ALLOW_FAKE_PAYMENTS ?? '';
  const allowFakePayments = BOOLEAN_TEXT[allowFakeText] ?? null;
  if (allowFakePayments === null) {
    errors.push('ALLOW_FAKE_PAYMENTS must be true or false');
  }

  const paymentGateway = source.PAYMENT_GATEWAY || 'off';
  if (!PAYMENT_GATEWAYS.includes(paymentGateway)) {
    errors.push(`PAYMENT_GATEWAY must be one of: ${PAYMENT_GATEWAYS.join(', ')}`);
  } else if (paymentGateway === 'fake' && nodeEnv === 'production' && allowFakePayments === false) {
    // The fake marks orders paid without any money changing hands, so a deployed server runs it
    // only when someone asked for that twice.
    errors.push(
      'PAYMENT_GATEWAY=fake is not allowed when NODE_ENV=production unless ALLOW_FAKE_PAYMENTS=true',
    );
  }

  if (errors.length > 0) {
    throw new Error(`Invalid environment:\n- ${errors.join('\n- ')}`);
  }

  return Object.freeze({
    nodeEnv,
    port,
    databaseUrl,
    corsOrigins: Object.freeze(corsOrigins),
    trustProxy: Number(trustProxyText),
    jwtAccessSecret,
    jwtIssuer: source.JWT_ISSUER || 'harvestx-api',
    jwtAudience: source.JWT_AUDIENCE || 'harvestx-web',
    cookieSameSite,
    googleClientId: source.GOOGLE_CLIENT_ID,
    appUrl: appUrl.href.replace(/\/+$/, ''),
    smtp: Object.freeze({
      host: source.SMTP_HOST,
      port: smtpPort,
      user: source.SMTP_USER,
      password: source.SMTP_PASSWORD,
    }),
    mailFrom: source.MAIL_FROM,
    cloudinary: Object.freeze({ ...cloudinary, folder: cloudinaryFolder }),
    fieldEncryptionKey,
    paymentGateway,
    allowFakePayments,
  });
};

// What the server says once when it starts. Pure, like parseEnv, so it can be tested.
export const startupWarnings = (config) =>
  config.nodeEnv === 'production' && config.paymentGateway === 'fake'
    ? ['PAYMENT_GATEWAY=fake in production: payments are simulated and no money is taken']
    : [];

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

// The Cloudinary SDK would read these by itself. Removed so that it is configured only from
// `env`, in config/cloudinary.js.
delete process.env.CLOUDINARY_URL;
delete process.env.CLOUDINARY_ACCOUNT_URL;
delete process.env.CLOUDINARY_API_PROXY;
