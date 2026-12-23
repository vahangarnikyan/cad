export interface Me {
  id: string;
  email: string;
}
export interface Admin extends Me {
  created_at: string;
  last_seen_at: string | null;
}
/** An account in the editor. */
interface Account {
  id: string;
  email: string;
  name: string;
  created_at: string;
  email_verified_at: string | null;
  blocked_at: string | null;
}
export interface UserRow extends Account {
  projects: number;
  /** Editable projects paid for now; null without an active subscription. */
  quantity: number | null;
  ends_at: string | null;
  last_seen_at: string | null;
}
export interface Subscription {
  id: string;
  quantity: number;
  period: 'month' | 'year' | 'grant';
  starts_at: string;
  ends_at: string;
  projects: { id: string; name: string }[];
}
export interface Order {
  id: string;
  user_id?: string | null;
  email?: string;
  kind: 'new' | 'add';
  period: 'month' | 'year';
  quantity: number;
  amount: number;
  currency: string;
  status: 'pending' | 'paid' | 'refunded';
  provider: string;
  provider_ref: string;
  note: string;
  created_at: string;
  paid_at: string | null;
}
export interface LogEntry {
  admin_email: string;
  user_id?: string | null;
  user_email?: string;
  action: string;
  details: Record<string, unknown>;
  created_at: string;
}
export interface UserDetails extends Account {
  hasPassword: boolean;
  projects: { id: string; name: string; type: string; updated_at: string; editable: boolean; sample: boolean }[];
  subscriptions: Subscription[];
  orders: Order[];
  log: LogEntry[];
  sessions: { id: string; device: string; ip: string; last_seen_at: string }[];
}
export interface Settings {
  aiModel: string | null;
  currency: 'USD' | 'EUR' | 'GBP';
  month: number | null;
  year: number | null;
  sampleProjectId: string | null;
  aiKeyConfigured: boolean;
  payments: 'paddle' | 'fake' | null;
  sample: { id: string; name: string; user_id: string; email: string } | null;
}
export interface AiModel {
  id: string;
  name: string;
  description: string;
}
