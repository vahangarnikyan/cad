import { randomUUID } from 'node:crypto';
import net from 'node:net';
import * as z from 'zod/v4';
import { sendReset } from './auth/links.js';
import type { Admin } from './auth/sessions.js';
import { checkConfig, config } from './config.js';
import { createDb } from './db.js';
import { createLimiter } from './limits.js';
import { createMailer } from './mail.js';

// npm run create-admin -w server -- name@example.com
// Makes an account for the admin app, and sends a link to set its password. When there is one already, only sends a new link.
// It has nothing to do with an account in the editor that has the same address.
const given = z.string().trim().toLowerCase().pipe(z.email()).safeParse(process.argv[2]);
if (!given.success) {
  console.error('Usage: npm run create-admin -w server -- name@example.com');
  process.exit(1);
}
checkConfig();
// The embedded database is a folder that only one process can have open.
const running = await new Promise<boolean>((resolve) => {
  const socket = net.connect(config.port, '127.0.0.1');
  socket.once('connect', () => (socket.destroy(), resolve(true)));
  socket.once('error', () => resolve(false));
});
if (running && !config.databaseUrl) {
  console.error(`Stop the server on port ${config.port} first: it has the database open.`);
  process.exit(1);
}
const db = await createDb();
const made = await db.query('insert into admins (id, email) values ($1, $2) on conflict (email) do nothing returning id', [randomUUID(), given.data]);
const admin = (await db.query<Admin>('select * from admins where email = $1', [given.data])).rows[0];
console.log(made.rows.length ? `${admin.email} is an admin now.` : `${admin.email} is an admin already.`);
const mail = createMailer({ info: (msg) => console.log(msg), error: (err, msg) => console.error(msg, err) });
await sendReset({ db, mail, limits: createLimiter(), payments: null }, admin, 'admin', true);
if (config.smtpUrl) console.log('A link to set the password is on its way by email.');
await db.close();
