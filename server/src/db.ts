import pg from 'pg';
import { config } from './config.js';

export interface Queryable {
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
}
export interface Db extends Queryable {
  kind: 'postgres' | 'pglite';
  /** Runs everything in one transaction: all of it happens, or nothing when fn throws. */
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// Each entry runs once, in order. Append new entries; never edit old ones.
const migrations: string[][] = [
  [
    `create table projects (
      id uuid primary key,
      name text not null,
      type text not null check (type in ('house', 'commercial', 'apartment')),
      settings jsonb not null default '{}',
      plot_file text,
      plot_width integer,
      plot_height integer,
      created_at timestamptz not null default now(),
      updated_at timestamptz not null default now()
    )`,
    `create table floors (
      id uuid primary key,
      project_id uuid not null references projects(id) on delete cascade,
      idx integer not null,
      name text not null,
      ceiling_height double precision not null,
      plan_file text,
      plan_width integer,
      plan_height integer,
      scale double precision,
      design jsonb not null default '{}',
      updated_at timestamptz not null default now()
    )`,
    `create index floors_project_idx on floors(project_id, idx)`,
  ],
  [
    `create table app_settings (
      id integer primary key check (id = 1),
      data jsonb not null default '{}'
    )`,
    `insert into app_settings (id) values (1)`,
  ],
  [
    `create table users (
      id uuid primary key,
      email text not null unique,
      name text not null default '',
      password_hash text,
      role text not null default 'user' check (role in ('user', 'admin')),
      email_verified_at timestamptz,
      blocked_at timestamptz,
      created_at timestamptz not null default now()
    )`,
    `create table sessions (
      id uuid primary key,
      user_id uuid not null references users(id) on delete cascade,
      app text not null check (app in ('web', 'admin')),
      device text not null default '',
      ip text not null default '',
      created_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now(),
      revoked_at timestamptz
    )`,
    `create index sessions_user_idx on sessions(user_id)`,
    `create table refresh_tokens (
      hash text primary key,
      session_id uuid not null references sessions(id) on delete cascade,
      expires_at timestamptz not null,
      used_at timestamptz
    )`,
    `create index refresh_tokens_session_idx on refresh_tokens(session_id)`,
    // data: what takes effect when the link is opened, such as the password chosen when registering.
    `create table email_tokens (
      hash text primary key,
      user_id uuid not null references users(id) on delete cascade,
      purpose text not null check (purpose in ('verify', 'reset', 'change_email')),
      data jsonb not null default '{}',
      expires_at timestamptz not null
    )`,
    `alter table projects add column owner_id uuid references users(id) on delete cascade`,
    `create index projects_owner_idx on projects(owner_id)`,
    `create index projects_plot_file_idx on projects(plot_file)`,
    `create index floors_plan_file_idx on floors(plan_file)`,
  ],
  [
    // period: what was paid for; 'grant' was given by an admin. An early end moves ends_at.
    `create table subscriptions (
      id uuid primary key,
      user_id uuid not null references users(id) on delete cascade,
      quantity integer not null check (quantity > 0),
      period text not null check (period in ('month', 'year', 'grant')),
      starts_at timestamptz not null,
      ends_at timestamptz not null check (ends_at >= starts_at),
      reminded_week_at timestamptz,
      reminded_day_at timestamptz,
      reminded_end_at timestamptz,
      created_at timestamptz not null default now()
    )`,
    `create index subscriptions_user_idx on subscriptions(user_id, ends_at)`,
    // The slots: which projects can be edited while the subscription is active.
    `create table subscription_projects (
      subscription_id uuid not null references subscriptions(id) on delete cascade,
      project_id uuid not null references projects(id) on delete cascade,
      created_at timestamptz not null default now(),
      primary key (subscription_id, project_id)
    )`,
    `create index subscription_projects_project_idx on subscription_projects(project_id)`,
    // Amounts in the smallest unit of the currency. subscription_id: the one it created, or added projects to.
    `create table orders (
      id uuid primary key,
      user_id uuid references users(id) on delete set null,
      email text not null,
      kind text not null check (kind in ('new', 'add')),
      period text not null check (period in ('month', 'year')),
      quantity integer not null check (quantity > 0),
      unit_amount integer not null,
      amount integer not null,
      currency text not null,
      project_ids jsonb not null default '[]',
      subscription_id uuid references subscriptions(id) on delete set null,
      status text not null default 'pending' check (status in ('pending', 'paid', 'refunded')),
      provider text not null,
      provider_ref text unique,
      note text not null default '',
      created_at timestamptz not null default now(),
      paid_at timestamptz
    )`,
    `create index orders_user_idx on orders(user_id, created_at)`,
    `create table payment_events (
      id text primary key,
      type text not null,
      data jsonb not null,
      created_at timestamptz not null default now()
    )`,
    `create table admin_log (
      id uuid primary key,
      admin_id uuid references users(id) on delete set null,
      admin_email text not null,
      user_id uuid references users(id) on delete set null,
      user_email text not null default '',
      action text not null,
      details jsonb not null default '{}',
      created_at timestamptz not null default now()
    )`,
    `create index admin_log_user_idx on admin_log(user_id, created_at)`,
  ],
  // Admins get accounts of their own, apart from the users of the editor.
  [
    `create table admins (
      id uuid primary key,
      email text not null unique,
      password_hash text,
      created_at timestamptz not null default now()
    )`,
    `create table admin_sessions (
      id uuid primary key,
      admin_id uuid not null references admins(id) on delete cascade,
      device text not null default '',
      ip text not null default '',
      created_at timestamptz not null default now(),
      last_seen_at timestamptz not null default now(),
      revoked_at timestamptz
    )`,
    `create index admin_sessions_admin_idx on admin_sessions(admin_id)`,
    `create table admin_refresh_tokens (
      hash text primary key,
      session_id uuid not null references admin_sessions(id) on delete cascade,
      expires_at timestamptz not null,
      used_at timestamptz
    )`,
    `create index admin_refresh_tokens_session_idx on admin_refresh_tokens(session_id)`,
    `create table admin_email_tokens (
      hash text primary key,
      admin_id uuid not null references admins(id) on delete cascade,
      purpose text not null check (purpose in ('reset')),
      data jsonb not null default '{}',
      expires_at timestamptz not null
    )`,
    `insert into admins (id, email, password_hash) select gen_random_uuid(), email, password_hash from users where role = 'admin'`,
    `alter table admin_log drop constraint admin_log_admin_id_fkey`,
    `update admin_log l set admin_id = (select a.id from admins a join users u on u.email = a.email where u.id = l.admin_id)`,
    `alter table admin_log add constraint admin_log_admin_id_fkey foreign key (admin_id) references admins(id) on delete set null`,
    // These links may have been made for the admin app, and would now change the password of the editor account.
    `delete from email_tokens where purpose = 'reset' and user_id in (select id from users where role = 'admin')`,
    `delete from sessions where app = 'admin'`,
    `alter table sessions drop column app`,
    `alter table users drop column role`,
  ],
  // The library. owner_id: null for what admins offer to everybody. tile_width: how wide one picture is on a wall, in meters.
  // archived_at: deleted, but still used by a design.
  [
    `create table assets (
      id uuid primary key,
      owner_id uuid references users(id) on delete cascade,
      kind text not null check (kind in ('texture')),
      name text not null,
      file text not null unique,
      width integer not null,
      height integer not null,
      tile_width double precision not null default 1,
      archived_at timestamptz,
      created_at timestamptz not null default now()
    )`,
    `create index assets_owner_idx on assets(owner_id)`,
  ],
];

/** Brings the tables up to date, or for tests, up to a version. */
export async function migrate(db: Db, versions = migrations.length) {
  await db.query('create table if not exists schema_migrations (version integer primary key)');
  const { rows } = await db.query<{ version: number }>('select version from schema_migrations');
  const done = new Set(rows.map((r) => r.version));
  for (let v = 0; v < versions; v++) {
    if (done.has(v)) continue;
    await db.tx(async (q) => {
      for (const sql of migrations[v]) await q.query(sql);
      await q.query('insert into schema_migrations (version) values ($1)', [v]);
    });
  }
}

/** memory: an empty database that is gone afterwards, for tests. versions: how many migrations to run, all by default. */
export async function createDb(opts: { memory?: boolean; versions?: number } = {}): Promise<Db> {
  let db: Db;
  if (config.databaseUrl && !opts.memory) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    await pool.query('select 1');
    db = {
      kind: 'postgres',
      query: (sql, params) => pool.query(sql, params as any[]) as any,
      async tx(fn) {
        const client = await pool.connect();
        let broken: Error | undefined;
        try {
          await client.query('begin');
          const result = await fn({ query: (sql, params) => client.query(sql, params as any[]) as any });
          await client.query('commit');
          return result;
        } catch (err) {
          await client.query('rollback').catch((e) => (broken = e));
          throw err;
        } finally {
          client.release(broken);
        }
      },
      close: () => pool.end(),
    };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = opts.memory ? new PGlite() : new PGlite(config.pgliteDir);
    await lite.waitReady;
    db = {
      kind: 'pglite',
      query: (sql, params) => lite.query(sql, params as any[]) as any,
      tx: (fn) => lite.transaction((t) => fn({ query: (sql, params) => t.query(sql, params as any[]) as any })) as any,
      close: () => lite.close(),
    };
  }
  await migrate(db, opts.versions);
  return db;
}
