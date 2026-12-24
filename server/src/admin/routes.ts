import { randomUUID } from 'node:crypto';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import * as z from 'zod/v4';
import { EDITABLE } from '../access.js';
import { addAsset, changeAsset, listAssets, removeAsset, sendSharedAsset } from '../assets.js';
import { listModels } from '../ai.js';
import { sendReset, sendVerification } from '../auth/links.js';
import { listSessions, requireLogin, revokeSessions, type User } from '../auth/sessions.js';
import { MAX_PROJECTS } from '../billing/orders.js';
import { endSubscription, lockUser } from '../billing/subscriptions.js';
import { config } from '../config.js';
import type { Context } from '../context.js';
import type { Queryable } from '../db.js';
import { HttpError } from '../errors.js';
import { CURRENCIES, loadSettings, saveSettings } from '../settings.js';

const Id = z.object({ id: z.uuid() });
const price = z.number().int().min(1).max(1_000_000).nullable();
const SettingsPatch = z.object({
  aiModel: z.string().trim().min(1).max(100).nullable().optional(),
  currency: z.enum(CURRENCIES).optional(),
  month: price.optional(),
  year: price.optional(),
  sampleProjectId: z.uuid().nullable().optional(),
});
const UserList = z.object({
  search: z.string().trim().max(200).default(''),
  status: z.enum(['all', 'active', 'expired', 'never', 'unverified', 'blocked']).default('all'),
  page: z.coerce.number().int().min(0).default(0),
});
const Grant = z.object({ quantity: z.number().int().min(1).max(MAX_PROJECTS), endsAt: z.iso.datetime() });
const Slot = z.object({ subscriptionId: z.uuid(), projectId: z.uuid() });
const PAGE = 50;

const ACTIVE = 'exists (select 1 from subscriptions s where s.user_id = u.id and s.starts_at <= now() and s.ends_at > now())';
const HAD = 'exists (select 1 from subscriptions s where s.user_id = u.id)';
const STATUS: Record<z.infer<typeof UserList>['status'], string> = {
  all: 'true',
  active: ACTIVE,
  expired: `${HAD} and not ${ACTIVE}`,
  never: `not ${HAD}`,
  unverified: 'u.email_verified_at is null',
  blocked: 'u.blocked_at is not null',
};

export function adminRoutes(app: FastifyInstance, ctx: Context) {
  const { db } = ctx;
  app.addHook('onRequest', requireLogin(db, 'admin'));

  const log = (q: Queryable, req: FastifyRequest, action: string, user: Pick<User, 'id' | 'email'> | null, details: object = {}) =>
    q.query('insert into admin_log (id, admin_id, admin_email, user_id, user_email, action, details) values ($1, $2, $3, $4, $5, $6, $7::jsonb)', [
      randomUUID(), req.admin.id, req.admin.email, user?.id ?? null, user?.email ?? '', action, JSON.stringify(details),
    ]);
  const target = async (req: FastifyRequest) => {
    const { rows } = await db.query<User>('select * from users where id = $1', [Id.parse(req.params).id]);
    if (!rows[0]) throw new HttpError(404, 'User not found.');
    return rows[0];
  };

  // ---- settings
  /** A project with its owner. */
  const sampleOf = async (id: string) => (await db.query('select p.id, p.name, u.id as user_id, u.email from projects p join users u on u.id = p.owner_id where p.id = $1', [id])).rows[0] ?? null;
  const settings = async () => {
    const saved = await loadSettings(db);
    return { ...saved, aiKeyConfigured: !!config.geminiApiKey, payments: ctx.payments?.name ?? null, sample: saved.sampleProjectId && (await sampleOf(saved.sampleProjectId)) };
  };
  app.get('/settings', settings);
  app.patch('/settings', async (req) => {
    const patch = SettingsPatch.parse(req.body);
    const sample = patch.sampleProjectId ? await sampleOf(patch.sampleProjectId) : null;
    if (patch.sampleProjectId && !sample) throw new HttpError(404, 'Project not found.');
    await db.tx(async (q) => {
      const before = await loadSettings(q);
      const changed = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== before[k as keyof typeof before]));
      if (!Object.keys(changed).length) return;
      await saveSettings(q, changed);
      // The log of the user whose project it is says so too.
      const theirs = 'sampleProjectId' in changed && sample;
      await log(q, req, 'settings', theirs ? { id: sample.user_id, email: sample.email } : null, theirs ? { ...changed, sampleProjectId: sample.name } : changed);
    });
    return settings();
  });
  app.get('/ai/models', async () => listModels());

  // ---- admins. New ones are only made on the server (create-admin), so that a stolen login cannot add more.
  app.get('/admins', async () => (await db.query('select a.id, a.email, a.created_at, (select max(s.last_seen_at) from admin_sessions s where s.admin_id = a.id) as last_seen_at from admins a order by a.email')).rows);
  app.delete('/admins/:id', async (req) => {
    const { id } = Id.parse(req.params);
    if (id === req.admin.id) throw new HttpError(400, 'You cannot remove yourself.');
    await db.tx(async (q) => {
      const { rows } = await q.query('delete from admins where id = $1 returning email', [id]);
      if (!rows[0]) throw new HttpError(404, 'Admin not found.');
      await log(q, req, 'remove_admin', null, { email: rows[0].email });
    });
    return { ok: true };
  });

  // ---- users
  app.get('/users', async (req) => {
    const { search, status, page } = UserList.parse(req.query);
    const where = `where ${STATUS[status]} and ($1 = '' or strpos(lower(u.email), lower($1)) > 0 or strpos(lower(u.name), lower($1)) > 0)`;
    const { rows } = await db.query(
      `select u.id, u.email, u.name, u.created_at, u.email_verified_at, u.blocked_at,
              (select count(*)::int from projects p where p.owner_id = u.id) as projects,
              (select sum(s.quantity)::int from subscriptions s where s.user_id = u.id and s.starts_at <= now() and s.ends_at > now()) as quantity,
              (select max(s.ends_at) from subscriptions s where s.user_id = u.id and s.starts_at <= now()) as ends_at,
              (select max(x.last_seen_at) from sessions x where x.user_id = u.id) as last_seen_at
       from users u ${where} order by u.created_at desc limit ${PAGE} offset $2`,
      [search, page * PAGE],
    );
    const total = await db.query(`select count(*)::int as n from users u ${where}`, [search]);
    return { users: rows, total: total.rows[0].n, pageSize: PAGE };
  });

  app.get('/users/:id', async (req) => {
    const { password_hash, ...user } = await target(req);
    const [projects, subscriptions, orders, history] = await Promise.all([
      db.query(`select p.id, p.name, p.type, p.updated_at, ${EDITABLE} as editable, p.id::text = (select data->>'sampleProjectId' from app_settings where id = 1) is true as sample from projects p where p.owner_id = $1 order by p.updated_at desc`, [user.id]),
      db.query(
        `select s.id, s.quantity, s.period, s.starts_at, s.ends_at,
                coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name) order by sp.created_at) from subscription_projects sp join projects p on p.id = sp.project_id where sp.subscription_id = s.id), '[]') as projects
         from subscriptions s where s.user_id = $1 order by s.starts_at desc`,
        [user.id],
      ),
      db.query('select id, kind, period, quantity, amount, currency, status, provider, provider_ref, note, created_at, paid_at from orders where user_id = $1 order by created_at desc', [user.id]),
      db.query('select admin_email, action, details, created_at from admin_log where user_id = $1 order by created_at desc limit 100', [user.id]),
    ]);
    return { ...user, hasPassword: !!password_hash, projects: projects.rows, subscriptions: subscriptions.rows, orders: orders.rows, log: history.rows, sessions: await listSessions(db, 'web', user.id) };
  });

  app.post('/users/:id/block', async (req) => {
    const user = await target(req);
    await db.tx(async (q) => {
      await q.query('update users set blocked_at = coalesce(blocked_at, now()) where id = $1', [user.id]);
      await revokeSessions(q, 'web', user.id);
      await log(q, req, 'block', user);
    });
    return { ok: true };
  });
  app.post('/users/:id/unblock', async (req) => {
    const user = await target(req);
    await db.tx(async (q) => {
      await q.query('update users set blocked_at = null where id = $1', [user.id]);
      await log(q, req, 'unblock', user);
    });
    return { ok: true };
  });
  app.post('/users/:id/end-sessions', async (req) => {
    const user = await target(req);
    await db.tx(async (q) => {
      await revokeSessions(q, 'web', user.id);
      await log(q, req, 'end_sessions', user);
    });
    return { ok: true };
  });
  app.post('/users/:id/send-verification', async (req) => {
    const user = await target(req);
    if (user.email_verified_at) throw new HttpError(409, 'The address is confirmed already.');
    await sendVerification(ctx, user, user);
    await log(db, req, 'send_verification', user);
    return { ok: true };
  });
  app.post('/users/:id/send-reset', async (req) => {
    const user = await target(req);
    await sendReset(ctx, user, 'web');
    await log(db, req, 'send_reset', user);
    return { ok: true };
  });

  // ---- subscriptions
  /** Changes the active subscription, or gives one that starts now. */
  app.post('/users/:id/grant', async (req) => {
    const user = await target(req);
    const { quantity, endsAt } = Grant.parse(req.body);
    if (+new Date(endsAt) <= Date.now()) throw new HttpError(400, 'The end must be in the future.');
    await db.tx(async (q) => {
      await lockUser(q, user.id);
      const { rows } = await q.query(
        `select s.id, s.ends_at, (select count(*)::int from subscription_projects sp where sp.subscription_id = s.id) as used
         from subscriptions s where s.user_id = $1 and s.starts_at <= now() and s.ends_at > now() order by s.ends_at desc limit 1`,
        [user.id],
      );
      const now = rows[0];
      if (now) {
        if (now.used > quantity) throw new HttpError(409, `${now.used} projects are in use. Free some first.`);
        await q.query('update subscriptions set quantity = $2, ends_at = $3, reminded_week_at = null, reminded_day_at = null, reminded_end_at = null where id = $1', [now.id, quantity, endsAt]);
        // A renewal that was paid keeps following on.
        await q.query('update subscriptions set starts_at = starts_at + ($2::timestamptz - $3::timestamptz), ends_at = ends_at + ($2::timestamptz - $3::timestamptz) where user_id = $1 and starts_at > now()', [user.id, endsAt, now.ends_at]);
      } else {
        const id = randomUUID();
        await q.query("insert into subscriptions (id, user_id, quantity, period, starts_at, ends_at) values ($1, $2, $3, 'grant', now(), $4)", [id, user.id, quantity, endsAt]);
        // When everything fits, there is nothing to choose.
        await q.query('insert into subscription_projects (subscription_id, project_id) select $1::uuid, id from projects where owner_id = $2::uuid and (select count(*) from projects where owner_id = $2::uuid) <= $3::int', [id, user.id, quantity]);
      }
      await log(q, req, now ? 'change_subscription' : 'grant_subscription', user, { quantity, endsAt });
    });
    return { ok: true };
  });
  app.post('/users/:id/end-subscription', async (req) => {
    const user = await target(req);
    const { id } = Id.parse(req.body);
    await db.tx(async (q) => {
      await lockUser(q, user.id);
      const { rows } = await q.query('select id from subscriptions where id = $1 and user_id = $2 and ends_at > now()', [id, user.id]);
      if (!rows.length) throw new HttpError(404, 'There is no such subscription running.');
      await endSubscription(q, id);
      await log(q, req, 'end_subscription', user, { subscription: id });
    });
    return { ok: true };
  });
  app.post('/users/:id/free-slot', async (req) => {
    const user = await target(req);
    const { subscriptionId, projectId } = Slot.parse(req.body);
    await db.tx(async (q) => {
      await lockUser(q, user.id);
      const { rows } = await q.query(
        'delete from subscription_projects sp using subscriptions s where s.id = sp.subscription_id and s.user_id = $1 and sp.subscription_id = $2 and sp.project_id = $3 returning sp.project_id',
        [user.id, subscriptionId, projectId],
      );
      if (!rows.length) throw new HttpError(404, 'This project has no place in that subscription.');
      await log(q, req, 'free_slot', user, { subscription: subscriptionId, project: projectId });
    });
    return { ok: true };
  });

  // ---- the library that everybody can choose from
  app.get('/assets', async () => listAssets(db, null));
  app.get('/assets/:id/file', (req, reply) => sendSharedAsset(db, req, reply));
  app.post('/assets', async (req, reply) => {
    const asset = await addAsset(db, req, null);
    await log(db, req, 'add_texture', null, { name: asset.name });
    return reply.code(201).send(asset);
  });
  app.patch('/assets/:id', async (req) => {
    const asset = await changeAsset(db, req, null);
    await log(db, req, 'change_texture', null, { name: asset.name });
    return asset;
  });
  app.delete('/assets/:id', async (req) => {
    const { name } = await removeAsset(db, req, null);
    await log(db, req, 'remove_texture', null, { name });
    return { ok: true };
  });

  // ---- lists
  app.get('/orders', async (req) => {
    const { page } = z.object({ page: z.coerce.number().int().min(0).default(0) }).parse(req.query);
    const { rows } = await db.query(
      `select o.id, o.user_id, o.email, o.kind, o.period, o.quantity, o.amount, o.currency, o.status, o.provider, o.provider_ref, o.note, o.created_at, o.paid_at
       from orders o order by o.created_at desc limit ${PAGE} offset $1`,
      [page * PAGE],
    );
    return { orders: rows, total: (await db.query('select count(*)::int as n from orders')).rows[0].n, pageSize: PAGE };
  });
  app.get('/log', async () => (await db.query('select admin_email, user_id, user_email, action, details, created_at from admin_log order by created_at desc limit 200')).rows);
}
