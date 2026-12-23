import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));
export const serverRoot = path.resolve(here, '..');
dotenv.config({ path: path.join(serverRoot, '.env'), quiet: true });

const env = (name: string) => process.env[name]?.trim() || '';
const production = env('NODE_ENV') === 'production';
const origin = (url: string) => url.replace(/\/+$/, '');

export const config = {
  production,
  port: Number(process.env.PORT || 3053),
  databaseUrl: env('DATABASE_URL'),
  pgliteDir: path.join(serverRoot, '.pgdata'),
  uploadDir: path.join(serverRoot, 'uploads'),
  geminiApiKey: env('GEMINI_API_KEY'),
  /** Where the two web apps are opened; links in emails go there, and only they may send changes. */
  webUrl: origin(env('WEB_URL') || 'http://localhost:5173'),
  adminUrl: origin(env('ADMIN_URL') || 'http://localhost:5174'),
  /** Set when a reverse proxy in front passes on the visitor's address. */
  trustProxy: env('TRUST_PROXY') === '1',
  /** Signs access tokens. Without one, they last until the server restarts; the browser then gets a new one by itself. */
  tokenSecret: env('TOKEN_SECRET') || randomBytes(32).toString('hex'),
  smtpUrl: env('SMTP_URL'),
  mailFrom: env('MAIL_FROM') || 'Area53 <no-reply@localhost>',
  paddle: {
    sandbox: env('PADDLE_ENV') !== 'live',
    apiKey: env('PADDLE_API_KEY'),
    clientToken: env('PADDLE_CLIENT_TOKEN'),
    webhookSecret: env('PADDLE_WEBHOOK_SECRET'),
    productId: env('PADDLE_PRODUCT_ID'),
  },
};

/** Refuses to run in production with settings missing that would make it unsafe or useless. */
export function checkConfig() {
  const paddle = { PADDLE_API_KEY: config.paddle.apiKey, PADDLE_CLIENT_TOKEN: config.paddle.clientToken, PADDLE_WEBHOOK_SECRET: config.paddle.webhookSecret, PADDLE_PRODUCT_ID: config.paddle.productId };
  const needed: Record<string, string> = production
    ? { TOKEN_SECRET: env('TOKEN_SECRET'), WEB_URL: env('WEB_URL'), ADMIN_URL: env('ADMIN_URL'), SMTP_URL: config.smtpUrl, MAIL_FROM: env('MAIL_FROM'), ...paddle }
    : config.paddle.apiKey
      ? paddle
      : {};
  const missing = Object.keys(needed).filter((k) => !needed[k]);
  if (missing.length) throw new Error(`Missing in server/.env: ${missing.join(', ')}`);
  if (production && env('TOKEN_SECRET').length < 32) throw new Error('TOKEN_SECRET must have at least 32 characters.');
}
