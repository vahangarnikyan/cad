import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import * as z from 'zod/v4';
import { deleteFiles } from '../files.js';
import { planOf } from '../billing/subscriptions.js';
import type { Context } from '../context.js';
import { HttpError } from '../errors.js';
import { sendAlreadyRegistered, sendEmailChange, sendPasswordChanged, sendReset, sendVerification, useToken } from './links.js';
import { checkPassword, hashPassword } from './passwords.js';
import { clearCookies, endSession, listSessions, refreshSession, requireLogin, revokeSessions, startSession, TABLES, type Admin, type User } from './sessions.js';
import type { AppName } from './tokens.js';

const email = z.string().trim().toLowerCase().max(200).pipe(z.email());
const password = z.string().max(200);
const name = z.string().trim().min(1).max(80);
const Register = z.object({ email, password, name });
const Login = z.object({ email, password });
const Email = z.object({ email });
const Token = z.object({ token: z.string().max(200) });
const Reset = Token.extend({ password });
const PasswordChange = z.object({ current: password, password });
const Password = z.object({ password });
const Id = z.object({ id: z.uuid() });

function checkNew(value: string) {
  if (value.length < 10) throw new HttpError(400, 'Use at least 10 characters for the password.');
}

/** Logging in and out, for either app. */
export function authRoutes(app: FastifyInstance, ctx: Context, which: AppName) {
  const { db, limits } = ctx;
  const t = TABLES[which];
  /** Of an admin, only what every account has is there. */
  const byEmail = async (address: string) => (await db.query<User>(`select * from ${t.accounts} where email = $1`, [address])).rows[0];
  /** The user, when the password is right. */
  async function identify(ip: string, body: z.infer<typeof Login>) {
    limits.hit(`${which}:login:${ip}`, 60, 15);
    const key = `${which}:login:${ip}:${body.email}`;
    limits.hit(key, 10, 15);
    const user = await byEmail(body.email);
    if (!(await checkPassword(body.password, user?.password_hash))) throw new HttpError(401, 'Wrong email or password.');
    limits.clear(key);
    if (user.blocked_at) throw new HttpError(403, 'This account is blocked. Contact support.');
    return user;
  }

  app.post('/login', async (req, reply) => {
    const user = await identify(req.ip, Login.parse(req.body));
    if (which === 'web' && !user.email_verified_at) throw new HttpError(403, 'Confirm your email address first: open the link we sent you.', 'UNVERIFIED');
    await startSession(db, req, reply, user, which);
    return { ok: true };
  });
  app.post('/refresh', async (req, reply) => {
    await refreshSession(db, req, reply, which);
    return { ok: true };
  });
  app.post('/logout', async (req, reply) => {
    await endSession(db, req, reply, which);
    return { ok: true };
  });
  app.post('/forgot', async (req) => {
    const body = Email.parse(req.body);
    limits.hit(`${which}:mail:${req.ip}`, 20, 60);
    limits.hit(`${which}:mail:${body.email}`, 5, 60);
    const user = await byEmail(body.email);
    if (user && !user.blocked_at) await sendReset(ctx, user, which);
    return { ok: true };
  });
  app.post('/reset', async (req) => {
    const body = Reset.parse(req.body);
    checkNew(body.password);
    const hash = await hashPassword(body.password);
    const user = await db.tx(async (q) => {
      const found = (await useToken(q, which, body.token, 'reset')).user;
      await q.query(`update ${t.accounts} set password_hash = $2 where id = $1`, [found.id, hash]);
      // The link came by email, so the address is theirs.
      if (which === 'web') await q.query('update users set email_verified_at = coalesce(email_verified_at, now()) where id = $1', [found.id]);
      await q.query(`delete from ${t.links} where ${t.owner} = $1`, [found.id]);
      await revokeSessions(q, which, found.id);
      return found;
    });
    sendPasswordChanged(ctx, user.email, which);
    return { ok: true };
  });

  if (which === 'admin') return;

  app.post('/register', async (req) => {
    const body = Register.parse(req.body);
    checkNew(body.password);
    limits.hit(`${which}:mail:${req.ip}`, 20, 60);
    limits.hit(`${which}:mail:${body.email}`, 5, 60);
    const chosen = { password_hash: await hashPassword(body.password), name: body.name };
    await db.query('insert into users (id, email) values ($1, $2) on conflict (email) do nothing', [randomUUID(), body.email]);
    const user = (await byEmail(body.email))!;
    if (user.email_verified_at) sendAlreadyRegistered(ctx, user.email);
    else {
      // Only to be able to ask for the email again. It is worth nothing before the address is confirmed.
      await db.query('update users set password_hash = $2, name = $3 where id = $1 and email_verified_at is null', [user.id, chosen.password_hash, chosen.name]);
      await sendVerification(ctx, user, chosen);
    }
    return { ok: true };
  });
  /** Sends the confirmation once more, to who registered. */
  app.post('/resend', async (req) => {
    const body = Login.parse(req.body);
    const user = await identify(req.ip, body);
    limits.hit(`${which}:mail:${body.email}`, 5, 60);
    if (!user.email_verified_at) await sendVerification(ctx, user, user);
    return { ok: true };
  });
  app.post('/verify', async (req) => {
    const { token } = Token.parse(req.body);
    await db.tx(async (q) => {
      const { user, data } = await useToken(q, 'web', token, 'verify');
      if (user.email_verified_at) return;
      await q.query('update users set email_verified_at = now(), password_hash = $2, name = $3 where id = $1', [user.id, data.password_hash, data.name]);
    });
    return { ok: true };
  });
  app.post('/confirm-email', async (req) => {
    const { token } = Token.parse(req.body);
    const { old, now } = await db.tx(async (q) => {
      const { user, data } = await useToken(q, 'web', token, 'change_email');
      const taken = await q.query('select 1 from users where email = $1', [data.email]);
      if (taken.rows.length) throw new HttpError(409, 'This address is used by another account.');
      await q.query('update users set email = $2 where id = $1', [user.id, data.email]);
      await q.query("delete from email_tokens where user_id = $1 and purpose = 'reset'", [user.id]);
      return { old: user.email, now: data.email as string };
    });
    ctx.mail({ to: old, subject: 'Your email address was changed', text: [`Your Area53 account now uses ${now}. If this was not you, contact support.`] });
    return { ok: true };
  });
}

/** The account of who is logged in. Admins can change their password and log out devices; the rest is for users. */
export function accountRoutes(app: FastifyInstance, ctx: Context, which: AppName) {
  const { db, limits } = ctx;
  const t = TABLES[which];
  app.addHook('onRequest', requireLogin(db, which));
  const account = (req: FastifyRequest): Admin => (which === 'admin' ? req.admin : req.user);

  async function confirm(user: Admin, given: string) {
    const key = `${which}:confirm:${user.id}`;
    limits.hit(key, 10, 15);
    if (!(await checkPassword(given, user.password_hash))) throw new HttpError(400, 'The password is not right.');
    limits.clear(key);
  }

  app.post('/password', async (req) => {
    const body = PasswordChange.parse(req.body);
    checkNew(body.password);
    const me = account(req);
    await confirm(me, body.current);
    const hash = await hashPassword(body.password);
    await db.tx(async (q) => {
      await q.query(`update ${t.accounts} set password_hash = $2 where id = $1`, [me.id, hash]);
      await q.query(`delete from ${t.links} where ${t.owner} = $1`, [me.id]);
      await revokeSessions(q, which, me.id, req.sessionId);
    });
    sendPasswordChanged(ctx, me.email, which);
    return { ok: true };
  });

  app.get('/sessions', async (req) => (await listSessions(db, which, account(req).id)).map((s) => ({ ...s, current: s.id === req.sessionId })));
  app.delete('/sessions/:id', async (req) => {
    await db.query(`update ${t.sessions} set revoked_at = now() where id = $1 and ${t.owner} = $2 and revoked_at is null`, [Id.parse(req.params).id, account(req).id]);
    return { ok: true };
  });
  app.post('/sessions/end-others', async (req) => {
    await revokeSessions(db, which, account(req).id, req.sessionId);
    return { ok: true };
  });

  if (which === 'admin') {
    app.get('/me', async ({ admin }) => ({ id: admin.id, email: admin.email }));
    return;
  }

  app.get('/me', async ({ user }) => ({ id: user.id, email: user.email, name: user.name, plan: await planOf(db, user.id) }));

  app.patch('/me', async (req) => {
    await db.query('update users set name = $2 where id = $1', [req.user.id, z.object({ name }).parse(req.body).name]);
    return { ok: true };
  });
  app.post('/email', async (req) => {
    const body = Login.parse(req.body);
    await confirm(req.user, body.password);
    if (body.email === req.user.email) throw new HttpError(400, 'This is your address already.');
    limits.hit(`${which}:mail:${body.email}`, 5, 60);
    const taken = (await db.query('select 1 from users where email = $1', [body.email])).rows.length;
    if (taken) sendAlreadyRegistered(ctx, body.email);
    else await sendEmailChange(ctx, req.user, body.email);
    return { ok: true };
  });

  app.post('/delete-account', async (req, reply) => {
    await confirm(req.user, Password.parse(req.body).password);
    const files = await db.tx(async (q) => {
      const { rows } = await q.query(
        `select plot_file as file from projects where owner_id = $1 and plot_file is not null
         union all select f.plan_file from floors f join projects p on p.id = f.project_id where p.owner_id = $1 and f.plan_file is not null
         union all select file from assets where owner_id = $1`,
        [req.user.id],
      );
      await q.query('delete from users where id = $1', [req.user.id]);
      return rows.map((r) => r.file as string);
    });
    await deleteFiles(files);
    clearCookies(reply, which);
    return { ok: true };
  });
}
