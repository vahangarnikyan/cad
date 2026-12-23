<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { api } from '../api';
import AppHeader from '../components/AppHeader.vue';
import { useAction } from '../composables/useAction';
import { count, day, money, totalOf } from '../lib/money';
import { payWithPaddle } from '../lib/paddle';
import { useSession } from '../stores/session';
import type { Billing, ProjectSummary } from '../types';
import AppAlert from '../components/ui/AppAlert.vue';
import AppDialog from '../components/ui/AppDialog.vue';
import ChoiceGroup from '../components/ui/ChoiceGroup.vue';
import CountField from '../components/ui/CountField.vue';

const session = useSession();
const billing = ref<Billing | null>(null);
const projects = ref<ProjectSummary[]>([]);
const loading = useAction();
const active = computed(() => billing.value?.subscriptions.filter((s) => s.active) ?? []);
const later = computed(() => billing.value?.subscriptions.filter((s) => !s.active) ?? []);
const nameOf = (id: string) => projects.value.find((p) => p.id === id)?.name ?? 'Deleted project';

async function load() {
  const [b, list] = await Promise.all([api.billing(), api.listProjects(), session.load()]);
  billing.value = b;
  projects.value = list.filter((p) => !p.sample);
}

// ---- a new period
const period = ref<'month' | 'year'>('month');
const quantity = ref(1);
const picked = ref<string[]>([]);
onMounted(async () => {
  if (!(await loading.run(load))) return;
  const now = active.value.at(-1);
  if (now && now.period !== 'grant') period.value = now.period;
  if (billing.value!.prices[period.value] === null) period.value = period.value === 'month' ? 'year' : 'month';
  quantity.value = now?.quantity ?? Math.max(1, projects.value.length);
});
const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= (billing.value?.maxProjects ?? 1);
const mustPick = computed(() => whole(quantity.value) && projects.value.length > quantity.value);
// Those that can be edited now come first.
watch([mustPick, quantity, projects], () => {
  if (!mustPick.value) return;
  const still = picked.value.filter((id) => projects.value.some((p) => p.id === id));
  const rest = projects.value.filter((p) => !still.includes(p.id)).sort((a, b) => Number(b.editable) - Number(a.editable)).map((p) => p.id);
  picked.value = [...still, ...(picked.value.length ? [] : rest)].slice(0, quantity.value);
});
const periods = computed(() =>
  (['month', 'year'] as const).flatMap((p) => {
    const each = billing.value?.prices[p] ?? null;
    return each === null ? [] : [{ value: p, label: p === 'month' ? '1 month' : '1 year', hint: `${money(each, billing.value!.currency)} per project` }];
  }),
);
const price = computed(() => billing.value?.prices[period.value] ?? null);

// ---- more projects in this one
const more = ref(1);
const morePrice = computed(() => billing.value?.add?.price ?? null);

// ---- paying
const paying = useAction();
const message = ref('');
const fakeOrder = ref<{ id: string; amount: string } | null>(null);
async function pay(body: Parameters<typeof api.createOrder>[0], amount: number) {
  message.value = '';
  await paying.run(async () => {
    const provider = billing.value!.provider!;
    const order = await api.createOrder(body);
    if (provider.name === 'fake') return void (fakeOrder.value = { id: order.id, amount: money(amount, billing.value!.currency) });
    if (await payWithPaddle({ token: provider.token, sandbox: provider.sandbox, transaction: order.ref })) await arrive(order.id);
  });
}
async function payFake() {
  const { id } = fakeOrder.value!;
  fakeOrder.value = null;
  await paying.run(async () => {
    await api.fakePay(id);
    await arrive(id);
  });
}
/** The payment is confirmed to the server, not to this page. */
async function arrive(id: string) {
  message.value = 'Waiting for the payment to be confirmed…';
  try {
    for (let i = 0; i < 30; i++) {
      if ((await api.getOrder(id)).status !== 'pending') {
        await load();
        message.value = 'Thank you! Your subscription is up to date.';
        return;
      }
      await new Promise((r) => setTimeout(r, 2000));
    }
    message.value = 'The payment is not confirmed yet. This can take a few minutes: reload this page later.';
  } catch (err) {
    message.value = '';
    throw err;
  }
}
const KIND = { new: { month: '1 month', year: '1 year' }, add: { month: 'Projects added', year: 'Projects added' } };
</script>

<template>
  <div class="site">
    <AppHeader title="Subscription" />
    <AppAlert v-if="loading.error.value" tone="danger">{{ loading.error.value }}</AppAlert>
    <p v-else-if="!billing" class="muted">Loading…</p>
    <div v-else class="sheets">
      <AppAlert v-if="message">{{ message }}</AppAlert>
      <AppAlert v-if="paying.error.value" tone="danger">{{ paying.error.value }}</AppAlert>

      <section class="widget">
        <h2>Now</h2>
        <template v-for="s in active" :key="s.id">
          <dl class="values">
            <div><dt>Editable projects</dt><dd>{{ s.quantity }}</dd></div>
            <div><dt>In use</dt><dd>{{ s.projects.length }} of {{ s.quantity }}</dd></div>
            <div><dt>Active until</dt><dd>{{ day(s.ends_at) }}</dd></div>
          </dl>
          <ul v-if="s.projects.length" class="chips"><li v-for="p in s.projects" :key="p">{{ nameOf(p) }}</li></ul>
        </template>
        <p v-if="!active.length">You have no active subscription. {{ projects.length ? 'You can look at your projects, but not change them.' : 'Subscribe to create projects.' }}</p>
        <AppAlert v-for="s in later" :key="s.id" tone="success">Renewed: {{ count(s.quantity, 'editable project') }} from {{ day(s.starts_at) }} to {{ day(s.ends_at) }}{{ s.projects.length ? ' (' + s.projects.map(nameOf).join(', ') + ')' : '' }}.</AppAlert>
      </section>

      <AppAlert v-if="!billing.provider || (billing.prices.month === null && billing.prices.year === null)">Subscriptions are not on sale yet.</AppAlert>
      <template v-else>
        <section v-if="billing.add && morePrice !== null" class="widget">
          <h2>Add projects</h2>
          <p class="muted">You only pay for the time that is left, until {{ day(billing.add.endsAt) }}.</p>
          <form class="form" @submit.prevent="pay({ kind: 'add', quantity: more }, totalOf(morePrice, more, billing.minimum))">
            <CountField v-model="more" label="More projects" :min="1" :max="billing.maxProjects" />
            <p class="price"><strong>{{ whole(more) ? money(totalOf(morePrice, more, billing.minimum), billing.currency) : '–' }}</strong> for {{ count(more, 'project') }}</p>
            <div><button class="btn primary" :disabled="paying.busy.value || !whole(more)">Pay</button></div>
          </form>
        </section>

        <section v-if="!later.length" class="widget">
          <h2>{{ active.length ? 'Renew' : 'Subscribe' }}</h2>
          <p v-if="active.length" class="muted">The new period starts when the current one ends, on {{ day(active.at(-1)!.ends_at) }}. It does not renew by itself.</p>
          <p v-else class="muted">Paid once for the period you choose. It does not renew by itself.</p>
          <form class="form" @submit.prevent="pay({ kind: 'new', period, quantity, projectIds: mustPick ? picked : [] }, totalOf(price!, quantity, billing.minimum))">
            <ChoiceGroup v-model="period" label="Period" :options="periods" />
            <CountField v-model="quantity" label="Editable projects" :min="1" :max="billing.maxProjects" />
            <fieldset v-if="mustPick" class="stack">
              <legend class="hint">Choose up to {{ quantity }} to keep editable ({{ picked.length }} chosen)</legend>
              <label v-for="p in projects" :key="p.id" class="check"><input v-model="picked" type="checkbox" :value="p.id" :disabled="!picked.includes(p.id) && picked.length >= quantity" /><span>{{ p.name }}</span></label>
              <p class="hint">The others become read-only. Nothing is deleted, and you can make them editable again by adding projects. You cannot switch projects during the period.</p>
            </fieldset>
            <p class="price"><strong>{{ whole(quantity) && price !== null ? money(totalOf(price, quantity, billing.minimum), billing.currency) : '–' }}</strong> for {{ count(quantity, 'project') }}</p>
            <div><button class="btn primary" :disabled="paying.busy.value || !whole(quantity) || price === null">Pay</button></div>
          </form>
        </section>
      </template>

      <section v-if="billing.orders.length" class="widget">
        <h2>Payments</h2>
        <div class="table-wrap scroll">
          <table class="table roomy">
            <thead><tr><th>Date</th><th>For</th><th class="num">Projects</th><th class="num">Amount</th></tr></thead>
            <tbody>
              <tr v-for="o in billing.orders" :key="o.id">
                <td>{{ day(o.paid_at ?? o.created_at) }}</td><td>{{ KIND[o.kind][o.period] }}</td><td class="num">{{ o.quantity }}</td>
                <td class="num"><span v-if="o.status === 'refunded'" class="muted">Refunded </span>{{ money(o.amount, o.currency) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <AppDialog v-if="fakeOrder" title="Test payment" @close="fakeOrder = null" @submit="payFake">
      <p>No payment provider is set up, so this is a pretend checkout for {{ fakeOrder.amount }}. No money is involved.</p>
      <template #action><button class="btn primary">Pretend to pay</button></template>
    </AppDialog>
  </div>
</template>
