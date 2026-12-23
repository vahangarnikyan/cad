import { config } from '../config.js';
import type { Context } from '../context.js';
import type { Queryable } from '../db.js';
import { HttpError } from '../errors.js';
import { TABLES, type Admin, type User } from './sessions.js';
import { hashToken, randomToken, type AppName } from './tokens.js';

type Purpose = 'verify' | 'reset' | 'change_email';
const url = (app: AppName) => (app === 'admin' ? config.adminUrl : config.webUrl);
const account = (app: AppName) => (app === 'admin' ? 'Area53 admin account' : 'Area53 account');

/** A token for a link in an email. It replaces earlier ones for the same purpose. */
async function createToken(q: Queryable, app: AppName, accountId: string, purpose: Purpose, hours: number, data: object = {}) {
  const token = randomToken();
  const t = TABLES[app];
  await q.query(`delete from ${t.links} where ${t.owner} = $1 and purpose = $2`, [accountId, purpose]);
  await q.query(`insert into ${t.links} (hash, ${t.owner}, purpose, data, expires_at) values ($1, $2, $3, $4::jsonb, now() + make_interval(hours => $5::int))`, [hashToken(token), accountId, purpose, JSON.stringify(data), hours]);
  return token;
}
/** Each token works once. */
export async function useToken<A extends AppName>(q: Queryable, app: A, token: string, purpose: Purpose): Promise<{ user: A extends 'web' ? User : Admin; data: any }> {
  const t = TABLES[app];
  const { rows } = await q.query(`delete from ${t.links} where hash = $1 and purpose = $2 returning ${t.owner} as owner, data, expires_at > now() as valid`, [hashToken(token), purpose]);
  const user = rows[0]?.valid && (await q.query(`select * from ${t.accounts} where id = $1 for update`, [rows[0].owner])).rows[0];
  if (!user) throw new HttpError(400, 'This link has expired or was already used.');
  return { user, data: rows[0].data };
}

/**
 * The password is only set once the link is opened. So whoever registers with somebody else's address
 * gets nothing: the real owner's own link brings their own password.
 */
export async function sendVerification(ctx: Context, user: { id: string; email: string }, chosen: { password_hash: string | null; name: string }) {
  const token = await createToken(ctx.db, 'web', user.id, 'verify', 24, { password_hash: chosen.password_hash, name: chosen.name });
  ctx.mail({
    to: user.email,
    subject: 'Confirm your email address',
    text: ['Confirm your email address to start using Area53. The link works for 24 hours.', 'If you did not register, ignore this email.'],
    link: { label: 'Confirm email address', url: `${config.webUrl}/verify?token=${token}` },
  });
}
export async function sendReset(ctx: Context, user: { id: string; email: string }, app: AppName, first = false) {
  const token = await createToken(ctx.db, app, user.id, 'reset', first ? 24 : 1);
  ctx.mail({
    to: user.email,
    subject: first ? 'Set your password' : 'Reset your password',
    text: [`Choose a new password for your ${account(app)}. The link works for ${first ? '24 hours' : '1 hour'}.`, 'If you did not ask for this, ignore this email. Your password stays as it is.'],
    link: { label: 'Choose a password', url: `${url(app)}/reset?token=${token}` },
  });
}
export async function sendEmailChange(ctx: Context, user: User, email: string) {
  const token = await createToken(ctx.db, 'web', user.id, 'change_email', 24, { email });
  ctx.mail({
    to: email,
    subject: 'Confirm your new email address',
    text: ['Confirm this address to use it for your Area53 account. The link works for 24 hours.', 'If you did not ask for this, ignore this email.'],
    link: { label: 'Confirm new address', url: `${config.webUrl}/confirm-email?token=${token}` },
  });
}
export function sendPasswordChanged(ctx: Context, email: string, app: AppName) {
  ctx.mail({
    to: email,
    subject: 'Your password was changed',
    text: [`The password of your ${account(app)} was changed, and your other devices were logged out.`, 'If this was not you, reset your password now.'],
    link: { label: 'Reset password', url: `${url(app)}/forgot` },
  });
}
export function sendAlreadyRegistered(ctx: Context, email: string) {
  ctx.mail({
    to: email,
    subject: 'You already have an account',
    text: ['Somebody tried to use this address for an Area53 account, but there is one already. If this was you, log in, or reset your password if you forgot it.'],
    link: { label: 'Log in', url: `${config.webUrl}/login` },
  });
}
