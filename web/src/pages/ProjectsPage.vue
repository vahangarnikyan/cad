<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import LengthInput from '../components/LengthInput.vue';
import SettingsDialog from '../components/SettingsDialog.vue';
import { useEditor } from '../stores/editor';
import type { ProjectSummary, ProjectType } from '../types';

const router = useRouter();
const ed = useEditor();
const projects = ref<ProjectSummary[] | null>(null);
const error = ref('');
const creating = ref(false);
const showSettings = ref(false);
const confirmDelete = ref<ProjectSummary | null>(null);

const TYPES: { id: ProjectType; label: string; hint: string }[] = [
  { id: 'house', label: 'House', hint: 'Floor plans and a plot' },
  { id: 'apartment', label: 'Apartment', hint: 'Floor plans only' },
  { id: 'commercial', label: 'Commercial', hint: 'Floor plans and a plot' },
];
const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t.id, t.label]));

const form = reactive({ name: '', type: 'house' as ProjectType, floorCount: 1, ceiling: 2.7, floors: [] as { name: string; ceilingHeight: number }[] });
const floorName = (i: number, count: number) => (count === 1 && form.type === 'apartment' ? 'Apartment' : i === 0 ? 'Ground floor' : `Floor ${i + 1}`);
const defaultNames = computed(() => new Set(Array.from({ length: 101 }, (_, i) => [floorName(i, 1), floorName(i, 2)]).flat()));

function syncFloors() {
  const count = Math.min(Math.max(Math.round(form.floorCount) || 1, 1), 100);
  form.floors = Array.from({ length: count }, (_, i) => {
    const old = form.floors[i];
    return { name: old && !defaultNames.value.has(old.name) ? old.name : floorName(i, count), ceilingHeight: old?.ceilingHeight ?? form.ceiling };
  });
}
watch(() => [form.floorCount, form.type], syncFloors);
function applyCeiling(meters: number | null) {
  if (meters === null) return;
  form.ceiling = meters;
  for (const f of form.floors) f.ceilingHeight = form.ceiling;
}

function openCreate() {
  Object.assign(form, { name: '', type: 'house', floorCount: 1, ceiling: 2.7, floors: [] });
  syncFloors();
  error.value = '';
  creating.value = true;
}

async function load() {
  try {
    projects.value = await api.listProjects();
  } catch (err) {
    error.value = (err as Error).message;
  }
}
onMounted(load);

const submitting = ref(false);
async function create() {
  submitting.value = true;
  error.value = '';
  try {
    const p = await api.createProject({ name: form.name, type: form.type, floors: form.floors });
    router.push(`/p/${p.id}`);
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    submitting.value = false;
  }
}

async function remove() {
  const p = confirmDelete.value;
  if (!p) return;
  confirmDelete.value = null;
  try {
    await api.deleteProject(p.id);
    await load();
  } catch (err) {
    error.value = (err as Error).message;
  }
}
</script>

<template>
  <div class="page">
    <header class="page-head">
      <div>
        <h1>Area53</h1>
        <p class="muted">Plan and engineer building developments</p>
      </div>
      <div class="row">
        <button class="btn" @click="showSettings = true">Settings</button>
        <button class="btn primary" @click="openCreate">New project</button>
      </div>
    </header>

    <p v-if="error && !creating" class="callout error">{{ error }}</p>
    <p v-if="projects === null && !error" class="muted">Loading…</p>
    <div v-else-if="projects && !projects.length" class="empty">
      <p>No projects yet.</p>
      <button class="btn primary" @click="openCreate">Create your first project</button>
    </div>
    <ul v-else-if="projects" class="cards">
      <li v-for="p in projects" :key="p.id" class="card" @click="router.push(`/p/${p.id}`)">
        <div class="card-main">
          <strong>{{ p.name }}</strong>
          <span class="muted">{{ TYPE_LABEL[p.type] }} · {{ p.floor_count }} {{ p.floor_count === 1 ? 'floor' : 'floors' }}</span>
        </div>
        <div class="card-foot">
          <span class="muted small">Edited {{ new Date(p.updated_at).toLocaleDateString() }}</span>
          <button class="btn ghost small" @click.stop="confirmDelete = p">Delete</button>
        </div>
      </li>
    </ul>

    <div v-if="creating" class="overlay" @pointerdown.self="creating = false">
      <form class="dialog" @submit.prevent="create">
        <h2>New project</h2>
        <label class="field">
          <span>Name</span>
          <input v-model.trim="form.name" type="text" required maxlength="120" placeholder="e.g. Lake house" v-focus />
        </label>
        <div class="field">
          <span>Type</span>
          <div class="segmented wide">
            <button v-for="t in TYPES" :key="t.id" type="button" :class="{ active: form.type === t.id }" @click="form.type = t.id">
              <strong>{{ t.label }}</strong><small>{{ t.hint }}</small>
            </button>
          </div>
        </div>
        <div class="grid2">
          <label class="field">
            <span>Floors</span>
            <input v-model.number="form.floorCount" type="number" min="1" max="100" required />
          </label>
          <label class="field">
            <span>Ceiling height, {{ ed.prefs.units }}</span>
            <LengthInput :value="form.ceiling" :min="1.5" :max="20" :step="0.05" required @change="applyCeiling" />
          </label>
        </div>
        <div v-if="form.floors.length > 1" class="field">
          <span>Per floor</span>
          <div class="floor-list">
            <div v-for="(f, i) in form.floors" :key="i" class="grid2">
              <input v-model.trim="f.name" type="text" required maxlength="60" :aria-label="`Floor ${i + 1} name`" />
              <LengthInput :value="f.ceilingHeight" :min="1.5" :max="20" :step="0.05" required @change="(m) => (f.ceilingHeight = m ?? f.ceilingHeight)" :aria-label="`Floor ${i + 1} ceiling height`" />
            </div>
          </div>
        </div>
        <p v-if="error" class="callout error">{{ error }}</p>
        <div class="dialog-actions">
          <button class="btn" type="button" @click="creating = false">Cancel</button>
          <button class="btn primary" type="submit" :disabled="submitting">Create project</button>
        </div>
      </form>
    </div>

    <div v-if="confirmDelete" class="overlay" @pointerdown.self="confirmDelete = null">
      <div class="dialog narrow">
        <h2>Delete “{{ confirmDelete.name }}”?</h2>
        <p class="muted">Its floor plans and wiring are deleted for good.</p>
        <div class="dialog-actions">
          <button class="btn" @click="confirmDelete = null">Cancel</button>
          <button class="btn danger" @click="remove">Delete project</button>
        </div>
      </div>
    </div>

    <SettingsDialog v-if="showSettings" @close="showSettings = false" />
  </div>
</template>
