import nodemailer from 'nodemailer';
import { config } from './config.js';

export interface Mail {
  to: string;
  subject: string;
  /** Paragraphs. A link gets a line of its own. */
  text: string[];
  link?: { label: string; url: string };
}
export type SendMail = (mail: Mail) => void;

const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

/**
 * Sends in the background: how long it takes must not tell a visitor whether an address has an account.
 * Without SMTP settings the emails go to the server log, for development.
 */
export function createMailer(log: { info(msg: string): void; error(obj: unknown, msg: string): void }): SendMail {
  if (!config.smtpUrl) {
    return (m) => log.info(`email to ${m.to}: ${m.subject}\n${[...m.text, ...(m.link ? [m.link.url] : [])].join('\n')}`);
  }
  const transport = nodemailer.createTransport(config.smtpUrl);
  return (m) => {
    const text = [...m.text, ...(m.link ? [m.link.url] : [])].join('\n\n');
    const html = m.text.map((p) => `<p>${escape(p)}</p>`).join('') + (m.link ? `<p><a href="${escape(m.link.url)}">${escape(m.link.label)}</a></p>` : '');
    transport.sendMail({ from: config.mailFrom, to: m.to, subject: m.subject, text, html }).catch((err: unknown) => log.error(err, `email not sent: ${m.subject}`));
  };
}
