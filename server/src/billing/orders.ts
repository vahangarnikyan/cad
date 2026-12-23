import { randomUUID } from 'node:crypto';
import type { Context } from '../context.js';
import type { Queryable } from '../db.js';
import { HttpError } from '../errors.js';
import { loadSettings, MIN_CHARGE, type AppSettings } from '../settings.js';
import type { User } from '../auth/sessions.js';
import { addSlot, currentSubscriptions, endSubscription, lockUser } from './subscriptions.js';

export const MAX_PROJECTS = 100;
export type NewOrder = { kind: 'new'; period: 'month' | 'year'; quantity: number; projectIds: string[] } | { kind: 'add'; quantity: number };

/** The amount per project, raised if the total would be under what can be charged. */
const atLeastMinimum = (unit: number, quantity: number, s: AppSettings) => Math.max(unit, Math.ceil(MIN_CHARGE[s.currency] / quantity));

/** The active subscription that projects can be added to, with the part of its period that is left. */
export async function extendable(q: Queryable, userId: string) {
  const { rows } = await q.query<{ id: string; period: 'month' | 'year'; quantity: number; ends_at: Date; left: number }>(
    `select id, period, quantity, ends_at,
            (extract(epoch from ends_at - now()) / extract(epoch from starts_at + case period when 'year' then interval '1 year' else interval '1 month' end - starts_at))::float8 as left
     from subscriptions where user_id = $1 and period <> 'grant' and starts_at <= now() and ends_at > now() order by ends_at desc limit 1`,
    [userId],
  );
  return rows[0] ?? null;
}
/** What one more project costs until the end of the period. Null when it is not for sale. */
export function addPrice(s: AppSettings, sub: { period: 'month' | 'year'; left: number }) {
  const full = s[sub.period];
  return full === null ? null : Math.ceil(full * sub.left);
}

export async function createOrder(ctx: Context, user: User, wish: NewOrder) {
  const { db, payments } = ctx;
  const settings = await loadSettings(db);
  if (!payments) throw new HttpError(503, 'Payments are not set up yet.');
  let unit: number | null;
  let period: 'month' | 'year';
  let target: string | null = null;
  let projectIds: string[] = [];
  let title: string;
  if (wish.kind === 'add') {
    const sub = await extendable(db, user.id);
    if (!sub) throw new HttpError(409, 'You have no active subscription to add projects to.');
    if (sub.quantity + wish.quantity > MAX_PROJECTS) throw new HttpError(400, `A subscription can have at most ${MAX_PROJECTS} projects.`);
    period = sub.period;
    target = sub.id;
    unit = addPrice(settings, sub);
    title = `Area53: more projects until ${new Date(sub.ends_at).toISOString().slice(0, 10)}`;
  } else {
    if ((await currentSubscriptions(db, user.id)).some((s) => !s.active)) throw new HttpError(409, 'You have renewed already. You can renew again once that period has started.');
    const own = (await db.query<{ id: string }>('select id from projects where owner_id = $1', [user.id])).rows.map((r) => r.id);
    projectIds = own.length <= wish.quantity ? own : [...new Set(wish.projectIds)].filter((id) => own.includes(id));
    if (projectIds.length > wish.quantity) throw new HttpError(400, 'You chose more projects than you are paying for.');
    period = wish.period;
    unit = settings[period];
    title = `Area53: 1 ${period} per project`;
  }
  if (unit === null) throw new HttpError(503, 'There is no price set for this yet.');
  unit = atLeastMinimum(unit, wish.quantity, settings);

  const id = randomUUID();
  const ref = await payments.create({ id, title, quantity: wish.quantity, unit_amount: unit, currency: settings.currency });
  await db.query(
    `insert into orders (id, user_id, email, kind, period, quantity, unit_amount, amount, currency, project_ids, subscription_id, provider, provider_ref)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11, $12, $13)`,
    [id, user.id, user.email, wish.kind, period, wish.quantity, unit, unit * wish.quantity, settings.currency, JSON.stringify(projectIds), target, payments.name, ref],
  );
  return { id, ref };
}

/** Gives what was paid for, once, however often it is called. */
export async function fulfil(q: Queryable, ref: string) {
  // The user first, as everywhere else, and only then the order.
  const owner = (await q.query('select user_id from orders where provider_ref = $1', [ref])).rows[0];
  if (!owner) return;
  const exists = !!owner.user_id && (await lockUser(q, owner.user_id));
  const order = (await q.query('select * from orders where provider_ref = $1 for update', [ref])).rows[0];
  if (order.status !== 'pending') return;
  let subscription: string | null = order.subscription_id;
  let note = '';
  if (!exists) note = 'Paid after the account was deleted: refund it.';
  else if (order.kind === 'add') {
    const { rows } = await q.query('update subscriptions set quantity = quantity + $2 where id = $1 and ends_at > now() returning id', [order.subscription_id, order.quantity]);
    if (!rows.length) {
      note = 'Paid after the subscription had ended: refund it, or grant a subscription.';
      subscription = null;
    }
  } else {
    subscription = randomUUID();
    // A renewal starts when what was paid before ends.
    await q.query(
      `insert into subscriptions (id, user_id, quantity, period, starts_at, ends_at)
       select $1::uuid, $2::uuid, $3::int, $4::text, start, start + case $4::text when 'year' then interval '1 year' else interval '1 month' end
       from (select greatest(now(), max(ends_at)) as start from subscriptions where user_id = $2::uuid) x`,
      [subscription, order.user_id, order.quantity, order.period],
    );
    const own = new Set((await q.query('select id from projects where owner_id = $1', [order.user_id])).rows.map((r) => r.id));
    for (const id of order.project_ids) if (own.has(id)) await addSlot(q, subscription, id);
  }
  await q.query("update orders set status = 'paid', paid_at = now(), subscription_id = $2, note = $3 where id = $1", [order.id, subscription, note]);
}

/** Takes back what the order gave. */
export async function refund(q: Queryable, ref: string, reason: string) {
  const owner = (await q.query('select user_id from orders where provider_ref = $1', [ref])).rows[0];
  if (!owner) return;
  if (owner.user_id) await lockUser(q, owner.user_id);
  const order = (await q.query('select * from orders where provider_ref = $1 for update', [ref])).rows[0];
  if (order.status === 'refunded') return;
  await q.query("update orders set status = 'refunded', note = $2 where id = $1", [order.id, reason]);
  if (order.status !== 'paid' || !order.subscription_id) return;
  if (order.kind === 'new') return void (await endSubscription(q, order.subscription_id));
  await q.query('update subscriptions set quantity = greatest(1, quantity - $2) where id = $1', [order.subscription_id, order.quantity]);
  // The projects that were made editable last lose their place.
  await q.query(
    `delete from subscription_projects where subscription_id = $1 and project_id in (
       select project_id from subscription_projects where subscription_id = $1 order by created_at, project_id
       offset (select quantity from subscriptions where id = $1))`,
    [order.subscription_id],
  );
}
