<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useAction } from '@web/composables/useAction';
import { count, day } from '@web/lib/money';
import { api } from '../api';
import LogTable from '../components/LogTable.vue';
import OrderTable from '../components/OrderTable.vue';
import type { Subscription, UserDetails } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';
import AppDialog from '@web/components/ui/AppDialog.vue';
import AppIcon from '@web/components/ui/AppIcon.vue';
import CountField from '@web/components/ui/CountField.vue';
import TextField from '@web/components/ui/TextField.vue';

const props = defineProps<{ id: string }>();
const user = ref<UserDetails | null>(null);
const { busy, error, run } = useAction();
const message = ref('');
const now = ref(Date.now());

const state = (s: Subscription) => (+new Date(s.ends_at) <= now.value ? 'Ended' : +new Date(s.starts_at) > now.value ? 'Starts later' : 'Active');
const active = computed(() => user.value?.subscriptions.find((s) => state(s) === 'Active'));
const PERIOD = { month: '1 month, paid', year: '1 year, paid', grant: 'Given by an admin' };

const form = reactive({ quantity: 1, until: '' });
const pad = (n: number) => String(n).padStart(2, '0');
const asInput = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
async function load() {
  user.value = await api.user(props.id);
  now.value = Date.now();
  const inAMonth = new Date();
  inAMonth.setMonth(inAMonth.getMonth() + 1);
  form.quantity = active.value?.quantity ?? Math.max(1, user.value.projects.length);
  form.until = asInput(active.value ? new Date(active.value.ends_at) : inAMonth);
}
onMounted(() => run(load));

async function act(done: string, job: () => Promise<unknown>) {
  message.value = '';
  if (await run(async () => (await job(), await load()))) message.value = done;
}
/** The day that was entered counts to its end, here. */
const grant = () => act('Subscription saved.', () => api.grant(props.id, { quantity: form.quantity, endsAt: new Date(`${form.until}T23:59:59`).toISOString() }));

/** Something that is asked about first. */
const asking = ref<{ title: string; text: string; button: string; tone?: 'primary'; go: () => unknown } | null>(null);
function confirmed() {
  asking.value!.go();
  asking.value = null;
}
const askBlock = () =>
  (asking.value = { title: 'Block this user?', text: 'They are logged out at once and cannot log in again until you unblock them. Their projects and subscription stay.', button: 'Block', go: () => act('User blocked.', () => api.act(props.id, 'block')) });
const askEnd = (s: Subscription) =>
  (asking.value = { title: 'End this subscription?', text: `${state(s) === 'Active' ? 'Its projects become read-only at once.' : 'It has not started, and never will.'} No money is returned: refunds are made in Paddle.`, button: 'End subscription', go: () => act('Subscription ended.', () => api.endSubscription(props.id, s.id)) });
const askFree = (s: Subscription, p: { id: string; name: string }) =>
  (asking.value = { title: `Free the place of “${p.name}”?`, text: 'The project becomes read-only, and the user can give the place to another one.', button: 'Free place', go: () => act('Place freed.', () => api.freeSlot(props.id, { subscriptionId: s.id, projectId: p.id })) });
const askSample = (p: { id: string; name: string }) =>
  (asking.value = { title: `Show “${p.name}” to everybody?`, text: `Every user without projects sees this drawing, read-only, with all later changes. Only do this with a project of your own, or when ${user.value!.email} agreed. It replaces the current sample.`, button: 'Use as sample', tone: 'primary', go: () => act('This is the sample project now.', () => api.saveSettings({ sampleProjectId: p.id })) });
</script>

<template>
  <header v-if="user" class="page-head">
    <div>
      <h1>{{ user.email }}</h1>
      <span v-if="user.blocked_at" class="badge danger">Blocked since {{ day(user.blocked_at) }}</span>
      <span v-if="!user.email_verified_at" class="badge">Email not confirmed</span>
    </div>
    <div>
      <button v-if="!user.email_verified_at" type="button" class="btn" :disabled="busy" @click="act('Confirmation email sent.', () => api.act(id, 'send-verification'))">Send confirmation again</button>
      <button type="button" class="btn" :disabled="busy" @click="act('Password link sent.', () => api.act(id, 'send-reset'))">Send password link</button>
      <button v-if="user.blocked_at" type="button" class="btn" :disabled="busy" @click="act('User unblocked.', () => api.act(id, 'unblock'))">Unblock</button>
      <button v-else type="button" class="btn danger" :disabled="busy" @click="askBlock">Block</button>
    </div>
  </header>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <AppAlert v-if="message" tone="success" closable @close="message = ''">{{ message }}</AppAlert>
    <template v-if="user">
      <section class="widget">
        <h2>Profile</h2>
        <dl class="values">
          <div><dt>Name</dt><dd>{{ user.name || 'None' }}</dd></div>
          <div><dt>Registered</dt><dd>{{ day(user.created_at) }}</dd></div>
          <div><dt>Email confirmed</dt><dd>{{ user.email_verified_at ? day(user.email_verified_at) : 'No' }}</dd></div>
          <div><dt>Projects</dt><dd>{{ user.projects.length }}</dd></div>
        </dl>
      </section>

      <section class="widget">
        <h2>Subscriptions</h2>
        <p v-if="!user.subscriptions.length" class="muted">None so far.</p>
        <div v-for="s in user.subscriptions" :key="s.id" class="sub">
          <div class="row">
            <span class="badge" :class="{ success: state(s) === 'Active' }">{{ state(s) }}</span>
            <strong>{{ count(s.quantity, 'project') }}</strong>
            <span>{{ day(s.starts_at) }} to {{ day(s.ends_at) }}</span>
            <span class="muted">{{ PERIOD[s.period] }}</span>
            <button v-if="state(s) !== 'Ended'" type="button" class="btn small quiet danger" :disabled="busy" @click="askEnd(s)">End</button>
          </div>
          <ul v-if="state(s) !== 'Ended' && s.projects.length" class="chips">
            <li v-for="p in s.projects" :key="p.id">{{ p.name }}<button type="button" title="Free place" :aria-label="`Free the place of ${p.name}`" :disabled="busy" @click="askFree(s, p)"><AppIcon name="close" :size="14" /></button></li>
          </ul>
        </div>
        <h3>{{ active ? 'Change the active one' : 'Give a subscription' }}</h3>
        <form class="form" @submit.prevent="grant">
          <div class="pair">
            <CountField v-model="form.quantity" label="Editable projects" :min="1" :max="100" />
            <TextField v-model="form.until" label="Until the end of" type="date" required />
          </div>
          <div><button class="btn primary" :disabled="busy">Save</button></div>
        </form>
        <p class="hint">Free of charge for the user.{{ active ? ' A paid renewal moves along with the end date.' : '' }}</p>
      </section>

      <section class="widget">
        <h2>Projects</h2>
        <p v-if="!user.projects.length" class="muted">None.</p>
        <div v-else class="table-wrap scroll">
          <table class="table roomy">
            <thead><tr><th>Name</th><th>Type</th><th>Access</th><th>Edited</th><th></th></tr></thead>
            <tbody>
              <tr v-for="p in user.projects" :key="p.id">
                <td class="wrap">{{ p.name }}</td><td>{{ p.type }}</td><td><span class="badge" :class="{ success: p.editable }">{{ p.editable ? 'Editable' : 'Read-only' }}</span></td><td>{{ day(p.updated_at) }}</td>
                <td class="end"><span v-if="p.sample" class="badge info">Sample</span><button v-else type="button" class="btn small" :disabled="busy" @click="askSample(p)">Use as sample</button></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="widget">
        <h2>Orders</h2>
        <p v-if="!user.orders.length" class="muted">None.</p>
        <OrderTable v-else :orders="user.orders" />
      </section>

      <section class="widget">
        <h2>Devices</h2>
        <p v-if="!user.sessions.length" class="muted">Not logged in anywhere.</p>
        <template v-else>
          <div class="table-wrap scroll">
            <table class="table roomy">
              <thead><tr><th>Device</th><th>Last active</th><th>IP address</th></tr></thead>
              <tbody>
                <tr v-for="s in user.sessions" :key="s.id"><td>{{ s.device }}</td><td>{{ new Date(s.last_seen_at).toLocaleString() }}</td><td>{{ s.ip }}</td></tr>
              </tbody>
            </table>
          </div>
          <div><button type="button" class="btn" :disabled="busy" @click="act('Devices logged out.', () => api.act(id, 'end-sessions'))">Log out all devices</button></div>
        </template>
      </section>

      <section v-if="user.log.length" class="widget">
        <h2>What admins did</h2>
        <LogTable :entries="user.log" />
      </section>
    </template>
  </div>

  <AppDialog v-if="asking" :title="asking.title" @close="asking = null" @submit="confirmed">
    <p>{{ asking.text }}</p>
    <template #action><button class="btn" :class="asking.tone ?? 'danger'">{{ asking.button }}</button></template>
  </AppDialog>
</template>
