<script setup lang="ts">
import { day } from '@web/lib/money';
import type { LogEntry } from '../types';

defineProps<{ entries: LogEntry[]; users?: boolean }>();
const ACTION: Record<string, string> = {
  block: 'Blocked',
  unblock: 'Unblocked',
  end_sessions: 'Logged out all devices',
  send_verification: 'Sent the confirmation email',
  send_reset: 'Sent a password link',
  grant_subscription: 'Gave a subscription',
  change_subscription: 'Changed the subscription',
  end_subscription: 'Ended a subscription',
  free_slot: 'Freed a place',
  settings: 'Changed settings',
  remove_admin: 'Removed an admin',
  add_texture: 'Added a texture',
  change_texture: 'Changed a texture',
  remove_texture: 'Deleted a texture',
};
const SETTING: Record<string, string> = { month: 'Price per month', year: 'Price per year', currency: 'Currency', sampleProjectId: 'Sample project', aiModel: 'AI model' };
function detail({ action, details: d }: LogEntry) {
  if (d.quantity) return `${d.quantity} projects until ${day(String(d.endsAt))}`;
  if (action === 'remove_admin') return String(d.email);
  if (action.endsWith('_texture')) return String(d.name);
  if (action !== 'settings') return '';
  const text = (k: string, v: unknown) => (v === null ? 'none' : k === 'month' || k === 'year' ? (Number(v) / 100).toFixed(2) : String(v));
  return Object.entries(d).map(([k, v]) => `${SETTING[k] ?? k}: ${text(k, v)}`).join(', ');
}
</script>

<template>
  <div class="table-wrap scroll">
    <table class="table roomy">
      <thead><tr><th>Date</th><th>Admin</th><th v-if="users">User</th><th>Action</th><th>Details</th></tr></thead>
      <tbody>
        <tr v-for="(e, i) in entries" :key="i">
          <td>{{ new Date(e.created_at).toLocaleString() }}</td>
          <td class="wrap">{{ e.admin_email }}</td>
          <td v-if="users" class="wrap"><RouterLink v-if="e.user_id" class="link" :to="`/users/${e.user_id}`">{{ e.user_email }}</RouterLink><template v-else>{{ e.user_email }}</template></td>
          <td>{{ ACTION[e.action] ?? e.action }}</td>
          <td class="wrap">{{ detail(e) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>
