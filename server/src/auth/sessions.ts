import { randomUUID } from 'node:crypto';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { config } from '../config.js';
import type { Db, Queryable } from '../db.js';
import { HttpError } from '../errors.js';
import { createAccessToken, hashToken, randomToken, readAccessToken, type AppName } from './tokens.js';

/** Somebody who uses the admin app. Not a user: they have no projects, and cannot log in to the editor. */
export interface Admin {
  id: string;
  email: string;
  password_hash: string | null;
  created_at: Date;
}
/** Somebody who uses the editor. */
export interface User extends Admin {
  name: string;
  email_verified_at: Date | null;
  blocked_at: Date | null;
}
declare module 'fastify' {
  interface FastifyRequest {
    /** Only in routes of the editor. */
    user: User;
    /** Only in routes of the admin app. */
    admin: Admin;
    sessionId: string;
  }
}

/** The accounts of the two apps have nothing in common but the code. owner: the column that points at the account. may: who may be logged in. */
export const TABLES = {
  web: { accounts: 'users', sessions: 'sessions', refresh: 'refresh_tokens', links: 'email_tokens', owner: 'user_id', may: 'u.blocked_at is null' },
  admin: { accounts: 'admins', sessions: 'admin_sessions', refresh: 'admin_refresh_tokens', links: 'admin_email_tokens', owner: 'admin_id', may: 'true' },
} as const satisfies Record<AppName, object>;

const ACCESS_SECONDS = 15 * 60;
const REFRESH_DAYS = 30;
/** Two tabs, or a retry after a lost answer, may use the same refresh token within this time. */
const REUSE_SECONDS = 30;

// The apps have cookies of their own: on localhost, all ports share them.
const COOKIES: Record<AppName, { access: string; refresh: string; refreshPath: string }> = {
  web: { access: 'a53_access', refresh: 'a53_refresh', refreshPath: '/api/auth' },
  admin: { access: 'a53_admin_access', refresh: 'a53_admin_refresh', refreshPath: '/api/admin/auth' },
};
const base = { httpOnly: true, sameSite: 'lax', secure: config.production } as const;

async function giveTokens(q: Queryable, reply: FastifyReply, session: string, app: AppName) {
  const refresh = randomToken();
  await q.query(`insert into ${TABLES[app].refresh} (hash, session_id, expires_at) values ($1, $2, now() + interval '${REFRESH_DAYS} days')`, [hashToken(refresh), session]);
  const names = COOKIES[app];
  reply.setCookie(names.access, createAccessToken(session, app, ACCESS_SECONDS), { ...base, path: '/', maxAge: ACCESS_SECONDS });
  reply.setCookie(names.refresh, refresh, { ...base, path: names.refreshPath, maxAge: REFRESH_DAYS * 86400 });
}
export function clearCookies(reply: FastifyReply, app: AppName) {
  const names = COOKIES[app];
  reply.clearCookie(names.access, { ...base, path: '/' });
  reply.clearCookie(names.refresh, { ...base, path: names.refreshPath });
}

/** The browser and system, as people know them: "Chrome on Windows". */
export function deviceName(agent = '') {
  const browser = /Edg\//.test(agent) ? 'Edge' : /OPR\//.test(agent) ? 'Opera' : /Firefox\//.test(agent) ? 'Firefox' : /Chrome\//.test(agent) ? 'Chrome' : /Safari\//.test(agent) ? 'Safari' : 'Unknown browser';
  const system = /iPhone|iPad/.test(agent) ? 'iOS' : /Android/.test(agent) ? 'Android' : /Windows/.test(agent) ? 'Windows' : /Mac OS X/.test(agent) ? 'macOS' : /Linux/.test(agent) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

export async function startSession(db: Db, req: FastifyRequest, reply: FastifyReply, account: { id: string }, app: AppName) {
  const id = randomUUID();
  const t = TABLES[app];
  await db.tx(async (q) => {
    await q.query(`insert into ${t.sessions} (id, ${t.owner}, device, ip) values ($1, $2, $3, $4)`, [id, account.id, deviceName(req.headers['user-agent']), req.ip]);
    await giveTokens(q, reply, id, app);
  });
}

/** New tokens for the refresh token in the cookie. A token that was replaced before has been copied: its session ends. */
export async function refreshSession(db: Db, req: FastifyRequest, reply: FastifyReply, app: AppName) {
  const token = req.cookies[COOKIES[app].refresh];
  const t = TABLES[app];
  const ok =
    !!token &&
    (await db.tx(async (q) => {
      const hash = hashToken(token);
      const { rows } = await q.query(
        `select t.session_id, t.used_at is not null as used, t.used_at < now() - interval '${REUSE_SECONDS} seconds' as reused
         from ${t.refresh} t join ${t.sessions} s on s.id = t.session_id join ${t.accounts} u on u.id = s.${t.owner}
         where t.hash = $1 and t.expires_at > now() and s.revoked_at is null and ${t.may}
         for update of t`,
        [hash],
      );
      const found = rows[0];
      if (!found) return false;
      if (found.reused) {
        await q.query(`update ${t.sessions} set revoked_at = now() where id = $1`, [found.session_id]);
        return false;
      }
      if (!found.used) await q.query(`update ${t.refresh} set used_at = now() where hash = $1`, [hash]);
      await giveTokens(q, reply, found.session_id, app);
      return true;
    }));
  if (!ok) {
    clearCookies(reply, app);
    throw new HttpError(401, 'Log in to continue.', 'LOGIN');
  }
}

/** Ends the session of either cookie: the access token may have run out. */
export async function endSession(db: Db, req: FastifyRequest, reply: FastifyReply, app: AppName) {
  const refresh = req.cookies[COOKIES[app].refresh];
  const session = readAccessToken(req.cookies[COOKIES[app].access], app);
  const t = TABLES[app];
  if (session) await db.query(`update ${t.sessions} set revoked_at = now() where id = $1`, [session]);
  if (refresh) await db.query(`update ${t.sessions} set revoked_at = now() where id = (select session_id from ${t.refresh} where hash = $1)`, [hashToken(refresh)]);
  clearCookies(reply, app);
}

/** For routes that need a login. The session is looked up every time, so logging out a device works at once. */
export function requireLogin(db: Db, app: AppName) {
  const t = TABLES[app];
  return async (req: FastifyRequest) => {
    const session = readAccessToken(req.cookies[COOKIES[app].access], app);
    const { rows } = session
      ? await db.query(
          `select u.*, s.last_seen_at < now() - interval '5 minutes' as idle
           from ${t.sessions} s join ${t.accounts} u on u.id = s.${t.owner}
           where s.id = $1 and s.revoked_at is null and ${t.may}`,
          [session],
        )
      : { rows: [] };
    if (!rows[0]) throw new HttpError(401, 'Log in to continue.', 'LOGIN');
    const { idle, ...account } = rows[0];
    if (idle) await db.query(`update ${t.sessions} set last_seen_at = now(), ip = $2 where id = $1`, [session, req.ip]);
    if (app === 'admin') req.admin = account;
    else req.user = account;
    req.sessionId = session!;
  };
}

export const revokeSessions = (q: Queryable, app: AppName, accountId: string, except: string | null = null) =>
  q.query(`update ${TABLES[app].sessions} set revoked_at = now() where ${TABLES[app].owner} = $1 and revoked_at is null and ($2::uuid is null or id <> $2::uuid)`, [accountId, except]);

export async function listSessions(q: Queryable, app: AppName, accountId: string) {
  const t = TABLES[app];
  const { rows } = await q.query(
    `select id, device, ip, created_at, last_seen_at from ${t.sessions} s
     where ${t.owner} = $1 and revoked_at is null and exists (select 1 from ${t.refresh} t where t.session_id = s.id and t.expires_at > now())
     order by last_seen_at desc`,
    [accountId],
  );
  return rows;
}
