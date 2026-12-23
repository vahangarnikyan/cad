import type { FastifyInstance } from 'fastify';
import * as z from 'zod/v4';
import { requireLogin } from '../auth/sessions.js';
import type { Context } from '../context.js';
import { HttpError } from '../errors.js';
import { loadSettings, MIN_CHARGE } from '../settings.js';
import { addPrice, createOrder, extendable, fulfil, MAX_PROJECTS, refund } from './orders.js';
import { currentSubscriptions } from './subscriptions.js';

const quantity = z.number().int().min(1).max(MAX_PROJECTS);
const Order = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), period: z.enum(['month', 'year']), quantity, projectIds: z.array(z.uuid()).max(1000).default([]) }),
  z.object({ kind: z.literal('add'), quantity }),
]);
const Id = z.object({ id: z.uuid() });

export function billingRoutes(app: FastifyInstance, ctx: Context) {
  const { db, payments, limits } = ctx;
  app.addHook('onRequest', requireLogin(db, 'web'));

  app.get('/', async ({ user }) => {
    const settings = await loadSettings(db);
    const more = await extendable(db, user.id);
    const orders = await db.query("select id, kind, period, quantity, amount, currency, status, created_at, paid_at from orders where user_id = $1 and status <> 'pending' order by created_at desc", [user.id]);
    return {
      currency: settings.currency,
      prices: { month: settings.month, year: settings.year },
      minimum: MIN_CHARGE[settings.currency],
      maxProjects: MAX_PROJECTS,
      provider: payments && { name: payments.name, ...payments.client },
      subscriptions: await currentSubscriptions(db, user.id),
      add: more && { endsAt: more.ends_at, price: addPrice(settings, more) },
      orders: orders.rows,
    };
  });

  app.post('/orders', async (req, reply) => {
    limits.hit(`order:${req.user.id}`, 30, 60);
    return reply.code(201).send(await createOrder(ctx, req.user, Order.parse(req.body)));
  });

  const load = async (id: string, userId: string) => {
    const { rows } = await db.query('select id, status, provider, provider_ref from orders where id = $1 and user_id = $2', [id, userId]);
    if (!rows[0]) throw new HttpError(404, 'Order not found.');
    return rows[0];
  };
  /** Asks the provider too, in case its message is late or lost. */
  app.get('/orders/:id', async (req) => {
    const { id } = Id.parse(req.params);
    let order = await load(id, req.user.id);
    if (order.status === 'pending' && payments?.name === order.provider && (await payments!.isPaid(order.provider_ref))) {
      await db.tx((q) => fulfil(q, order.provider_ref));
      order = await load(id, req.user.id);
    }
    return { id: order.id, status: order.status };
  });

  if (payments?.name === 'fake') {
    app.post('/orders/:id/fake-pay', async (req) => {
      const order = await load(Id.parse(req.params).id, req.user.id);
      if (order.provider !== 'fake') throw new HttpError(409, 'This order belongs to another payment provider.');
      await db.tx((q) => fulfil(q, order.provider_ref));
      return { ok: true };
    });
  }
}

/** Messages from the payment provider. Each is handled once; when that fails, the provider sends it again. */
export function webhookRoutes(app: FastifyInstance, ctx: Context) {
  // The signature is over the exact bytes.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer' }, (_req, body, done) => done(null, body));
  app.post('/paddle', async (req) => {
    const event = Buffer.isBuffer(req.body) ? ctx.payments?.readEvent(req.body, req.headers['paddle-signature'] as string | undefined) : null;
    if (!event) throw new HttpError(401, 'Not signed by the payment provider.');
    await ctx.db.tx(async (q) => {
      const { rows } = await q.query('insert into payment_events (id, type, data) values ($1, $2, $3::jsonb) on conflict (id) do nothing returning id', [event.id, event.type, JSON.stringify(event.data)]);
      if (!rows.length) return;
      if (event.kind === 'paid') await fulfil(q, event.ref);
      else if (event.kind === 'refunded') await refund(q, event.ref, event.reason);
      else if (event.kind === 'note') await q.query('update orders set note = $2 where provider_ref = $1', [event.ref, event.reason]);
    });
    return { ok: true };
  });
}
