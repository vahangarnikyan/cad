import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.js';
import { HttpError } from '../errors.js';

export interface OrderToPay {
  id: string;
  title: string;
  quantity: number;
  unit_amount: number;
  currency: string;
}
export type PaymentEvent = { id: string; type: string; data: unknown } & (
  | { kind: 'paid'; ref: string }
  | { kind: 'refunded'; ref: string; reason: string }
  | { kind: 'note'; ref: string; reason: string }
  | { kind: 'other' }
);
/** Who takes the payments. ref: its own id of a payment. */
export interface PaymentProvider {
  name: 'paddle' | 'fake';
  /** What the browser needs to open the checkout. */
  client: Record<string, unknown>;
  create(order: OrderToPay): Promise<string>;
  isPaid(ref: string): Promise<boolean>;
  /** Null when the message does not come from the provider. */
  readEvent(rawBody: Buffer, signature: string | undefined): PaymentEvent | null;
}

/** Signature header: ts=<seconds>;h1=<hex of HMAC-SHA256 over "ts:body">. There can be several h1 while the secret is being replaced. */
export function signedByPaddle(rawBody: Buffer, header: string | undefined, secret: string, now = Date.now()) {
  const parts = (header ?? '').split(';').map((p) => p.split('=') as [string, string | undefined]);
  const ts = parts.find(([k]) => k === 'ts')?.[1];
  if (!ts || !(Math.abs(now / 1000 - Number(ts)) <= 30)) return false;
  const wanted = createHmac('sha256', secret).update(`${ts}:`).update(rawBody).digest();
  return parts.some(([k, v]) => {
    const given = Buffer.from((k === 'h1' && v) || '', 'hex');
    return given.length === wanted.length && timingSafeEqual(given, wanted);
  });
}

/** Paddle Billing. Prices are ours: each payment brings its own, for one product in Paddle. */
export function paddleProvider(): PaymentProvider {
  const { apiKey, clientToken, webhookSecret, productId, sandbox } = config.paddle;
  const call = async (method: string, path: string, body?: unknown) => {
    let res: Response;
    try {
      res = await fetch(`https://${sandbox ? 'sandbox-api' : 'api'}.paddle.com${path}`, {
        method,
        headers: { authorization: `Bearer ${apiKey}`, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new HttpError(502, 'The payment service is not reachable. Try again in a moment.');
    }
    const answer: any = await res.json().catch(() => null);
    // Not for the visitor: goes to the log as an internal error.
    if (!res.ok) throw new Error(`Paddle ${method} ${path}: ${res.status} ${answer?.error?.code ?? ''} ${answer?.error?.detail ?? ''}`);
    return answer.data;
  };
  return {
    name: 'paddle',
    client: { token: clientToken, sandbox },
    async create(o) {
      const transaction = await call('POST', '/transactions', {
        currency_code: o.currency,
        custom_data: { order_id: o.id },
        items: [
          {
            quantity: o.quantity,
            price: {
              product_id: productId,
              name: o.title,
              description: o.title,
              unit_price: { amount: String(o.unit_amount), currency_code: o.currency },
              // The number of projects is part of the order, so it cannot be changed in the checkout.
              quantity: { minimum: o.quantity, maximum: o.quantity },
            },
          },
        ],
      });
      return transaction.id;
    },
    async isPaid(ref) {
      return ['paid', 'completed'].includes((await call('GET', `/transactions/${ref}`)).status);
    },
    readEvent(rawBody, signature) {
      if (!signedByPaddle(rawBody, signature, webhookSecret)) return null;
      const { event_id: id, event_type: type, data } = JSON.parse(rawBody.toString());
      const event = { id, type, data };
      if (type === 'transaction.completed') return { ...event, kind: 'paid', ref: data.id };
      if (type === 'adjustment.created' || type === 'adjustment.updated') {
        const ref = data.transaction_id;
        if (data.action === 'chargeback') return { ...event, kind: 'refunded', ref, reason: 'Chargeback' };
        if (data.action === 'refund' && data.status === 'approved') return data.type === 'full' ? { ...event, kind: 'refunded', ref, reason: 'Refunded' } : { ...event, kind: 'note', ref, reason: 'Partly refunded' };
        if (data.action === 'chargeback_reverse') return { ...event, kind: 'note', ref, reason: 'Chargeback was reversed: consider granting the subscription again' };
      }
      return { ...event, kind: 'other' };
    },
  };
}

/** For development and tests: a button in the app instead of a payment. */
export function fakeProvider(): PaymentProvider {
  if (config.production) throw new Error('The fake checkout must not run in production.');
  return { name: 'fake', client: {}, create: async (o) => `fake_${o.id}`, isPaid: async () => false, readEvent: () => null };
}
export const choosePayments = () => (config.paddle.apiKey ? paddleProvider() : config.production ? null : fakeProvider());
