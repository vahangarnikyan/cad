import { expect, it } from 'vitest';
import { hashPassword } from './auth/passwords.js';
import { createDb, migrate } from './db.js';

it('gives admins an account of their own, and leaves the rest with their editor account', async () => {
  const db = await createDb({ memory: true, versions: 4 });
  const hash = await hashPassword('correct horse');
  const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
  const [boss, user] = [id(1), id(2)];
  await db.query("insert into users (id, email, name, password_hash, role, email_verified_at) values ($1, 'boss@example.com', 'Boss', $3, 'admin', now()), ($2, 'user@example.com', 'User', $3, 'user', now())", [boss, user, hash]);
  await db.query("insert into sessions (id, user_id, app) values ($1, $4, 'web'), ($2, $4, 'admin'), ($3, $5, 'web')", [id(3), id(4), id(5), boss, user]);
  await db.query("insert into refresh_tokens (hash, session_id, expires_at) values ('w', $1, now()), ('a', $2, now())", [id(3), id(4)]);
  await db.query("insert into email_tokens (hash, user_id, purpose, expires_at) values ('b', $1, 'reset', now()), ('u', $2, 'reset', now())", [boss, user]);
  await db.query("insert into projects (id, name, type, owner_id) values ($1, 'House', 'house', $2)", [id(6), boss]);
  await db.query("insert into subscriptions (id, user_id, quantity, period, starts_at, ends_at) values ($1, $2, 1, 'grant', now(), now())", [id(7), boss]);
  await db.query("insert into admin_log (id, admin_id, admin_email, user_id, action) values ($1, $3, 'boss@example.com', $4, 'block'), ($2, null, 'gone@example.com', $4, 'block')", [id(8), id(9), boss, user]);

  await migrate(db);
  const all = async (sql: string) => (await db.query(sql)).rows;
  const admins = await all('select id, email, password_hash from admins');
  expect(admins).toEqual([{ id: expect.any(String), email: 'boss@example.com', password_hash: hash }]);
  expect(admins[0].id).not.toBe(boss);
  expect(await all('select admin_id, admin_email from admin_log order by id')).toEqual([{ admin_id: admins[0].id, admin_email: 'boss@example.com' }, { admin_id: null, admin_email: 'gone@example.com' }]);
  expect(await all('select id from users order by id')).toEqual([{ id: boss }, { id: user }]);
  expect(await all('select owner_id from projects')).toEqual([{ owner_id: boss }]);
  expect(await all('select user_id from subscriptions')).toEqual([{ user_id: boss }]);
  expect(await all('select id from sessions order by id')).toEqual([{ id: id(3) }, { id: id(5) }]);
  expect(await all('select hash from refresh_tokens')).toEqual([{ hash: 'w' }]);
  expect(await all('select hash from email_tokens')).toEqual([{ hash: 'u' }]);
  await migrate(db);
  await db.close();
});
