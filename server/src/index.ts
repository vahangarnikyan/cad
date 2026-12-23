import { buildApp } from './app.js';
import { cleanUp, sendReminders } from './billing/reminders.js';
import { checkConfig, config } from './config.js';
import { createDb } from './db.js';

checkConfig();
const db = await createDb();
const { app, ctx } = await buildApp(db);
app.log.info(`database: ${db.kind}, payments: ${ctx.payments?.name ?? 'none'}`);

const hourly = () => Promise.all([sendReminders(ctx), cleanUp(ctx)]).catch((err) => app.log.error(err, 'hourly work failed'));
setInterval(hourly, 60 * 60 * 1000);
void hourly();

await app.listen({ port: config.port, host: '127.0.0.1' });
