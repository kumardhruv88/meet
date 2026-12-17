import type { Env } from '@watchalong/config';
import nodemailer from 'nodemailer';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(mail: Mail): Promise<void>;
}

/** SMTP: Mailpit locally (no auth/TLS), any SMTP provider (e.g. Resend) in production. */
export function smtpMailer(env: Env): Mailer {
  const transport = nodemailer.createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SECURE,
    ...(env.SMTP_USER === undefined
      ? {}
      : { auth: { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } }),
  });
  return {
    async send(mail) {
      await transport.sendMail({ from: env.MAIL_FROM, ...mail });
    },
  };
}

/** Development: print the email to stdout so the magic link can be clicked from the terminal. */
export function logMailer(
  write: (line: string) => void = (line) => process.stdout.write(line),
): Mailer {
  return {
    send(mail) {
      write(`\n----- email to ${mail.to}: ${mail.subject} -----\n${mail.text}\n-----\n\n`);
      return Promise.resolve();
    },
  };
}
