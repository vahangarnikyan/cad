import fs from 'node:fs/promises';
import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import * as z from 'zod/v4';
import { adminRoutes } from './admin/routes.js';
import { AiError } from './ai.js';
import { accountRoutes, authRoutes } from './auth/routes.js';
import { choosePayments, type PaymentProvider } from './billing/provider.js';
import { billingRoutes, webhookRoutes } from './billing/routes.js';
import { config } from './config.js';
import type { Context } from './context.js';
import type { Db } from './db.js';
import { HttpError } from './errors.js';
import { createLimiter } from './limits.js';
import { createMailer, type SendMail } from './mail.js';
import { assetRoutes, projectRoutes, uploadRoutes } from './routes.js';

const LOCAL = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/;

export async function buildApp(db: Db, opts: { mail?: SendMail; payments?: PaymentProvider | null; quiet?: boolean } = {}) {
  const app = Fastify({ logger: opts.quiet ? false : { level: 'info' }, bodyLimit: 20 * 1024 * 1024, trustProxy: config.trustProxy });
  const ctx: Context = { db, mail: opts.mail ?? createMailer(app.log), limits: createLimiter(), payments: opts.payments === undefined ? choosePayments() : opts.payments };

  app.setErrorHandler((err: any, _req, reply) => {
    if (err instanceof z.ZodError) return reply.code(400).send({ error: 'Invalid request: ' + err.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') });
    if (err instanceof HttpError) return reply.code(err.statusCode).send({ error: err.message, code: err.code });
    if (err instanceof AiError) return reply.code(err.status).send({ error: err.message });
    if (err.statusCode && err.statusCode < 500) return reply.code(err.statusCode).send({ error: err.message });
    app.log.error(err);
    return reply.code(500).send({ error: 'Internal server error.' });
  });

  // Browsers say which site a change comes from. Other sites must not use the visitor's cookies.
  app.addHook('onRequest', async (req) => {
    const from = req.headers.origin;
    if (!from || ['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return;
    if (from !== config.webUrl && from !== config.adminUrl && (config.production || !LOCAL.test(from))) throw new HttpError(403, 'Requests from this site are not allowed.');
  });

  await fs.mkdir(config.uploadDir, { recursive: true });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 40 * 1024 * 1024, files: 1 } });
  await app.register(fastifyStatic, { root: config.uploadDir, serve: false });

  app.get('/api/health', async () => ({ ok: true, db: db.kind }));
  await app.register(async (a) => authRoutes(a, ctx, 'web'), { prefix: '/api/auth' });
  await app.register(async (a) => accountRoutes(a, ctx, 'web'), { prefix: '/api/account' });
  await app.register(async (a) => billingRoutes(a, ctx), { prefix: '/api/billing' });
  await app.register(async (a) => webhookRoutes(a, ctx), { prefix: '/api/webhooks' });
  await app.register(async (a) => projectRoutes(a, ctx), { prefix: '/api' });
  await app.register(async (a) => assetRoutes(a, ctx), { prefix: '/api/assets' });
  await app.register(async (a) => uploadRoutes(a, ctx), { prefix: '/uploads' });
  await app.register(async (a) => authRoutes(a, ctx, 'admin'), { prefix: '/api/admin/auth' });
  await app.register(async (a) => accountRoutes(a, ctx, 'admin'), { prefix: '/api/admin/account' });
  await app.register(async (a) => adminRoutes(a, ctx), { prefix: '/api/admin' });
  return { app, ctx };
}
