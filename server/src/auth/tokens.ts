import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';

/** Random, for links and refresh tokens. The database only knows their hashes. */
export const randomToken = () => randomBytes(32).toString('base64url');
export const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');

export type AppName = 'web' | 'admin';
interface Access {
  session: string;
  app: AppName;
  expires: number;
}
const sign = (body: string) => createHmac('sha256', config.tokenSecret).update(body).digest();

export function createAccessToken(session: string, app: AppName, seconds: number) {
  const body = Buffer.from(JSON.stringify({ session, app, expires: Date.now() + seconds * 1000 } satisfies Access)).toString('base64url');
  return `${body}.${sign(body).toString('base64url')}`;
}
/** The session the token is for, or null when it is forged, expired or for the other app. */
export function readAccessToken(token: string | undefined, app: AppName): string | null {
  const [body, mac] = (token ?? '').split('.');
  if (!body || !mac) return null;
  const given = Buffer.from(mac, 'base64url');
  const wanted = sign(body);
  if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) return null;
  const access = JSON.parse(Buffer.from(body, 'base64url').toString()) as Access;
  return access.app === app && access.expires > Date.now() ? access.session : null;
}
