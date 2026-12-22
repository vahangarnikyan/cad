<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { api } from '../api';
import { UNITS } from '../lib/units';
import { PREF_MAX, clampPref, useEditor } from '../stores/editor';
import type { AiModel, AppSettings } from '../types';

const emit = defineEmits<{ close: [] }>();
const settings = ref<AppSettings | null>(null);
const models = ref<AiModel[]>([]);
const model = ref<string>('');
const error = ref('');
const loading = ref(true);
const saving = ref(false);
const ed = useEditor();
const units = ref(ed.prefs.units);
const snapDistance = ref(ed.prefs.snapDistance);
const align = ref(ed.prefs.align);
const alignDistance = ref(ed.prefs.alignDistance);
const cableGap = ref(ed.prefs.cableGap);

onMounted(async () => {
  try {
    settings.value = await api.getSettings();
    model.value = settings.value.aiModel ?? '';
    if (settings.value.aiKeyConfigured) models.value = await api.listAiModels();
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    loading.value = false;
  }
});

async function save() {
  saving.value = true;
  error.value = '';
  try {
    ed.prefs.units = units.value;
    ed.prefs.snapDistance = clampPref('snapDistance', snapDistance.value);
    ed.prefs.align = align.value;
    ed.prefs.alignDistance = clampPref('alignDistance', alignDistance.value);
    ed.prefs.cableGap = clampPref('cableGap', cableGap.value);
    await api.patchSettings({ aiModel: model.value || null });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <div class="overlay" @pointerdown.self="emit('close')">
    <form class="dialog" @submit.prevent="save">
      <h2>Settings</h2>
      <h3>Editor</h3>
      <div class="field">
        <span>Units</span>
        <div class="segmented">
          <button v-for="u in UNITS" :key="u" type="button" :class="{ active: units === u }" :aria-pressed="units === u" @click="units = u">{{ u }}</button>
        </div>
      </div>
      <p class="muted small">For lengths on the drawing and in the panels, also where you type them in. Areas stay in m², cable lengths in m. Saved in this browser.</p>
      <label class="field">
        <span>Snap distance, px: {{ snapDistance }}</span>
        <input v-model.number="snapDistance" type="range" min="0" :max="PREF_MAX.snapDistance" step="1" />
      </label>
      <p class="muted small">
        How close, on screen, a wall point must be to a point, a wall, or a level/plumb line before it snaps. 0 turns this snapping off. Hold Shift while dragging to skip level/plumb snapping. Saved in this browser.
      </p>
      <label class="check"><input v-model="align" type="checkbox" /> Align to other walls (A)</label>
      <label class="field">
        <span>Alignment distance, px: {{ alignDistance }}</span>
        <input v-model.number="alignDistance" type="range" min="0" :max="PREF_MAX.alignDistance" step="1" :disabled="!align" />
      </label>
      <p class="muted small">
        How close, on screen, a dragged wall point must be to the height or the upright line of a point on another wall, however far away, before it lines up with it. A pink line shows which point that is. Hold Shift while dragging to skip it. Saved in this browser.
      </p>
      <label class="field">
        <span>Gap between parallel cables, px: {{ cableGap }}</span>
        <input v-model.number="cableGap" type="range" min="0" :max="PREF_MAX.cableGap" step="1" />
      </label>
      <p class="muted small">
        Empty space, on screen, between cables that run side by side. It stays the same at every zoom. 0 lets them touch, but never overlap. Saved in this browser.
      </p>
      <h3>AI wall detection</h3>
      <p v-if="loading" class="muted">Loading…</p>
      <template v-else>
        <p v-if="settings && !settings.aiKeyConfigured" class="callout warn">
          No Gemini API key is configured. Add <code>GEMINI_API_KEY</code> to <code>server/.env</code> and restart the server; the available models will then be listed here.
        </p>
        <label class="field">
          <span>Gemini model</span>
          <select v-if="models.length" v-model="model">
            <option value="">Not selected</option>
            <option v-if="model && !models.some((m) => m.id === model)" :value="model">{{ model }} (not in the current list)</option>
            <option v-for="m in models" :key="m.id" :value="m.id">{{ m.name }} — {{ m.id }}</option>
          </select>
          <input v-else v-model.trim="model" type="text" placeholder="Model id, e.g. as listed in Google AI Studio" />
        </label>
        <p class="muted small">
          {{ models.find((m) => m.id === model)?.description || 'Used to turn an uploaded floor plan into walls. Stronger vision models trace walls more accurately.' }}
        </p>
      </template>
      <p v-if="error" class="callout error">{{ error }}</p>
      <div class="dialog-actions">
        <button class="btn" type="button" @click="emit('close')">Cancel</button>
        <button class="btn primary" type="submit" :disabled="loading || saving">Save</button>
      </div>
    </form>
  </div>
</template>
