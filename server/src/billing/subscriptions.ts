import type { Queryable } from '../db.js';
import { HttpError } from '../errors.js';

export interface Subscription {
  id: string;
  quantity: number;
  period: 'month' | 'year' | 'grant';
  starts_at: Date;
  ends_at: Date;
  active: boolean;
  /** The projects that can be edited with it. */
  projects: string[];
}

/** Everything that changes what a user may do waits for this, so that two requests cannot take the same place. */
export async function lockUser(q: Queryable, userId: string) {
  return (await q.query('select id from users where id = $1 for update', [userId])).rows.length > 0;
}

/** The active subscriptions and those that start later, in order. */
export async function currentSubscriptions(q: Queryable, userId: string): Promise<Subscription[]> {
  const { rows } = await q.query(
    `select s.id, s.quantity, s.period, s.starts_at, s.ends_at, s.starts_at <= now() as active,
            coalesce((select json_agg(sp.project_id order by sp.created_at) from subscription_projects sp where sp.subscription_id = s.id), '[]') as projects
     from subscriptions s where s.user_id = $1 and s.ends_at > now() order by s.starts_at, s.created_at`,
    [userId],
  );
  return rows;
}
const hasRoom = (s: Subscription) => s.projects.length < s.quantity;

/** What the web app needs to know everywhere. */
export async function planOf(q: Queryable, userId: string) {
  const active = (await currentSubscriptions(q, userId)).filter((s) => s.active);
  return {
    active: active.length > 0,
    endsAt: active.length ? new Date(Math.max(...active.map((s) => +new Date(s.ends_at)))) : null,
    freeSlots: active.reduce((n, s) => n + Math.max(0, s.quantity - s.projects.length), 0),
  };
}

export const addSlot = (q: Queryable, subscriptionId: string, projectId: string) =>
  q.query('insert into subscription_projects (subscription_id, project_id) values ($1, $2) on conflict do nothing', [subscriptionId, projectId]);

/** Makes a project editable, if the subscription has room. Run it in a transaction. */
export async function takeSlot(q: Queryable, userId: string, projectId: string) {
  await lockUser(q, userId);
  const subs = await currentSubscriptions(q, userId);
  const active = subs.filter((s) => s.active);
  if (!active.some((s) => s.projects.includes(projectId))) {
    const free = active.find(hasRoom);
    if (!free) throw new HttpError(403, active.length ? 'All projects of your subscription are in use.' : 'You need an active subscription.', 'NO_SLOT');
    await addSlot(q, free.id, projectId);
  }
  // A renewal that is paid already has the project too, if there is room.
  for (const s of subs) if (!s.active && hasRoom(s) && !s.projects.includes(projectId)) await addSlot(q, s.id, projectId);
}

/** Ends it now. One that has not started is taken away. */
export async function endSubscription(q: Queryable, id: string) {
  await q.query('delete from subscriptions where id = $1 and starts_at > now()', [id]);
  await q.query('update subscriptions set ends_at = now() where id = $1 and ends_at > now()', [id]);
}
