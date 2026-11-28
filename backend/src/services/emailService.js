import nodemailer from 'nodemailer';
import { env } from '../config/env.js';
import { buildEmail } from './emailTemplates.js';

const IMPLICIT_TLS_PORT = 465;

let transport;

const createSmtpTransport = () => {
  const implicitTls = env.smtp.port === IMPLICIT_TLS_PORT;
  return nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: implicitTls,
    // Never send credentials over a connection that could not be upgraded to TLS.
    requireTLS: !implicitTls,
    auth: { user: env.smtp.user, pass: env.smtp.password },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
};

// Tests replace the transport with a stub, so no real email is ever sent from them.
export const setMailTransport = (replacement) => {
  transport = replacement;
};

// Call only after COMMIT. Not awaited by requests: waiting would let the response time,
// or an SMTP failure, reveal whether an address has an account.
export const sendMailInBackground = (mail) => {
  if (!mail) {
    return;
  }
  const { to, kind, language, token } = mail;

  Promise.resolve()
    .then(() => {
      transport ??= createSmtpTransport();
      const content = buildEmail(kind, language, { token });
      return transport.sendMail({ from: env.mailFrom, to, ...content });
    })
    .catch((error) => {
      // The error text from a mail server can repeat the recipient, so log codes only.
      console.error(
        `Sending the ${kind} email failed:`,
        error.code ?? error.name,
        error.responseCode ?? '',
      );
    });
};
