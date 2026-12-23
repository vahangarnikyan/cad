import type { Db } from './db.js';
import type { Limiter } from './limits.js';
import type { SendMail } from './mail.js';
import type { PaymentProvider } from './billing/provider.js';

/** What the routes work with. */
export interface Context {
  db: Db;
  mail: SendMail;
  limits: Limiter;
  /** Null when nothing can be sold. */
  payments: PaymentProvider | null;
}
