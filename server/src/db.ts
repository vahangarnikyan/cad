import pg from 'pg';
import { config } from './config.js';

export interface Db {
  kind: 'postgres' | 'pglite';
  query<T = any>(sql: string, params?: unknown[]): Promise<{ rows: T[] }>;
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
];

export async function createDb(): Promise<Db> {
  let db: Db;
  if (config.databaseUrl) {
    const pool = new pg.Pool({ connectionString: config.databaseUrl });
    await pool.query('select 1');
    db = { kind: 'postgres', query: (sql, params) => pool.query(sql, params as any[]) as any };
  } else {
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite(config.pgliteDir);
    await lite.waitReady;
    db = { kind: 'pglite', query: (sql, params) => lite.query(sql, params as any[]) as any };
  }
  await db.query('create table if not exists schema_migrations (version integer primary key)');
  const { rows } = await db.query<{ version: number }>('select version from schema_migrations');
  const done = new Set(rows.map((r) => r.version));
  for (let v = 0; v < migrations.length; v++) {
    if (done.has(v)) continue;
    for (const sql of migrations[v]) await db.query(sql);
    await db.query('insert into schema_migrations (version) values ($1)', [v]);
  }
  return db;
}
