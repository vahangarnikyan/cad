import { TABLES } from '../auth/sessions.js';
import { config } from '../config.js';
import type { Context } from '../context.js';

// From the most to the least urgent. due: in terms of subscription s.
const STAGES = [
  { column: 'reminded_end_at', due: "s.ends_at <= now() and s.ends_at > now() - interval '3 days'", subject: 'Your subscription has ended', text: () => 'Your Area53 subscription has ended. Your projects are still there, but read-only. Renew to edit them again.' },
  { column: 'reminded_day_at', due: "s.ends_at > now() and s.ends_at <= now() + interval '1 day'", subject: 'Your subscription ends within a day', text: (end: string) => `Your Area53 subscription ends on ${end}. After that your projects are read-only until you renew.` },
  { column: 'reminded_week_at', due: "s.ends_at > now() + interval '1 day' and s.ends_at <= now() + interval '7 days'", subject: 'Your subscription ends soon', text: (end: string) => `Your Area53 subscription ends on ${end}. Renew before then to keep editing: the new period starts when this one ends, so no days are lost.` },
];

/** Tells people whose subscription ends, once per stage, unless they have renewed. */
export async function sendReminders({ db, mail }: Pick<Context, 'db' | 'mail'>) {
  for (const { column, due, subject, text } of STAGES) {
    const { rows } = await db.query<{ email: string; ends_at: Date }>(
      `update subscriptions s set ${column} = now() from users u
       where u.id = s.user_id and s.${column} is null and u.blocked_at is null and s.starts_at < s.ends_at and s.starts_at <= now() and ${due}
         and not exists (select 1 from subscriptions later where later.user_id = s.user_id and later.id <> s.id and later.ends_at > greatest(s.ends_at, now()))
       returning u.email, s.ends_at`,
    );
    for (const r of rows) {
      const end = new Date(r.ends_at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
      mail({ to: r.email, subject, text: [text(end)], link: { label: 'Renew', url: `${config.webUrl}/subscription` } });
    }
  }
}

/** Removes what has run out. */
export async function cleanUp({ db }: Pick<Context, 'db'>) {
  for (const { links, refresh, sessions } of Object.values(TABLES)) {
    await db.query(`delete from ${links} where expires_at < now()`);
    await db.query(`delete from ${refresh} where expires_at < now()`);
    await db.query(`delete from ${sessions} s where s.created_at < now() - interval '1 day' and not exists (select 1 from ${refresh} t where t.session_id = s.id)`);
  }
}
