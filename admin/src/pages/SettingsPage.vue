<script setup lang="ts">
import { computed, onMounted, reactive, ref } from 'vue';
import { useAction } from '@web/composables/useAction';
import { api } from '../api';
import type { AiModel, Settings } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';
import SelectField from '@web/components/ui/SelectField.vue';
import TextField from '@web/components/ui/TextField.vue';

const settings = ref<Settings | null>(null);
const models = ref<AiModel[]>([]);
const modelsError = ref('');
const form = reactive({ currency: 'USD' as Settings['currency'], month: '' as number | '', year: '' as number | '', model: '' });
const { busy, error, run } = useAction();
const saved = ref(false);
const modelOptions = computed(() => [
  { value: '', label: 'Not selected' },
  ...(form.model && !models.value.some((m) => m.id === form.model) ? [{ value: form.model, label: `${form.model} (not in the current list)` }] : []),
  ...models.value.map((m) => ({ value: m.id, label: m.name, detail: m.id })),
]);

function show(s: Settings) {
  settings.value = s;
  const units = (cents: number | null) => (cents === null ? '' : cents / 100);
  Object.assign(form, { currency: s.currency, month: units(s.month), year: units(s.year), model: s.aiModel ?? '' });
}
onMounted(async () => {
  await run(async () => show(await api.settings()));
  if (!settings.value?.aiKeyConfigured) return;
  try {
    models.value = await api.aiModels();
  } catch (err) {
    modelsError.value = (err as Error).message;
  }
});
async function save() {
  saved.value = false;
  const cents = (v: number | '') => (v === '' ? null : Math.round(v * 100));
  saved.value = await run(async () =>
    show(await api.saveSettings({ currency: form.currency, month: cents(form.month), year: cents(form.year), aiModel: form.model || null })),
  );
}
/** Leaves what is being typed in the form alone. */
const removeSample = () => run(async () => void (settings.value!.sample = (await api.saveSettings({ sampleProjectId: null })).sample));
</script>

<template>
  <header class="page-head"><h1>Settings</h1></header>
  <form class="sheets" @submit.prevent="save">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <template v-if="settings">
      <section class="widget">
        <h2>Prices</h2>
        <AppAlert v-if="settings.payments === 'fake'" tone="warning">No payment provider is set up. Users see a pretend checkout, which only works in development.</AppAlert>
        <AppAlert v-else-if="!settings.payments" tone="warning">No payment provider is set up, so nothing can be sold.</AppAlert>
        <div class="form">
          <SelectField v-model="form.currency" label="Currency" :options="(['USD', 'EUR', 'GBP'] as const).map((value) => ({ value, label: value }))" />
          <TextField v-model.number="form.month" label="One project for 1 month" type="number" min="0.01" max="10000" step="0.01" placeholder="Not for sale" raised :unit="form.currency" />
          <TextField v-model.number="form.year" label="One project for 1 year" type="number" min="0.01" max="10000" step="0.01" placeholder="Not for sale" raised :unit="form.currency" />
        </div>
        <p class="hint">New prices apply to orders from now on. Leave a price empty to not sell that period.</p>
      </section>
      <section class="widget">
        <h2>Sample project</h2>
        <div v-if="settings.sample" class="row">
          <span><strong>{{ settings.sample.name }}</strong> of <RouterLink class="link" :to="`/users/${settings.sample.user_id}`">{{ settings.sample.email }}</RouterLink></span>
          <button class="btn small" type="button" :disabled="busy" @click="removeSample">Remove</button>
        </div>
        <p v-else>None.</p>
        <p class="hint">Users without projects see it, read-only, with every later change. To choose one, open its owner under Users and press “Use as sample”.</p>
      </section>
      <section class="widget">
        <h2>AI wall detection</h2>
        <AppAlert v-if="!settings.aiKeyConfigured" tone="warning">No Gemini API key is configured. Add <code>GEMINI_API_KEY</code> to <code>server/.env</code> and restart the server; the available models will then be listed here.</AppAlert>
        <AppAlert v-if="modelsError" tone="danger">{{ modelsError }}</AppAlert>
        <div class="form">
          <SelectField v-if="models.length" v-model="form.model" label="Gemini model" :options="modelOptions" />
          <TextField v-else v-model.trim="form.model" label="Gemini model" placeholder="As listed in Google AI Studio" raised />
        </div>
        <p class="hint">{{ models.find((m) => m.id === form.model)?.description || 'Used to turn an uploaded floor plan into walls. Stronger vision models trace walls more accurately.' }}</p>
      </section>
      <div class="row"><button class="btn primary" :disabled="busy">Save</button><span v-if="saved" class="muted" role="status">Saved.</span></div>
    </template>
  </form>
</template>
