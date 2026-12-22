import fs from 'node:fs/promises';
import multipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import Fastify from 'fastify';
import { config } from './config.js';
import { createDb } from './db.js';
import { registerRoutes } from './routes.js';

const app = Fastify({ logger: { level: 'info' }, bodyLimit: 20 * 1024 * 1024 });

await fs.mkdir(config.uploadDir, { recursive: true });
const db = await createDb();
app.log.info(`database: ${db.kind}`);

await app.register(multipart, { limits: { fileSize: 40 * 1024 * 1024, files: 1 } });
await app.register(fastifyStatic, { root: config.uploadDir, prefix: '/uploads/', immutable: true, maxAge: '30d' });
registerRoutes(app, db);

await app.listen({ port: config.port, host: '127.0.0.1' });
