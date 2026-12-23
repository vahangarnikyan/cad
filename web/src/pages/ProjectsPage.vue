<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import AppHeader from '../components/AppHeader.vue';
import LengthInput from '../components/LengthInput.vue';
import SettingsDialog from '../components/SettingsDialog.vue';
import { useEditor } from '../stores/editor';
import { useSession } from '../stores/session';
import type { ProjectSummary, ProjectType } from '../types';
import AppAlert from '../components/ui/AppAlert.vue';
import AppDialog from '../components/ui/AppDialog.vue';
import AppIcon from '../components/ui/AppIcon.vue';
import ChoiceGroup from '../components/ui/ChoiceGroup.vue';
import CountField from '../components/ui/CountField.vue';
import TextField from '../components/ui/TextField.vue';
import PlanPicture from '../components/PlanPicture.vue';

const router = useRouter();
const ed = useEditor();
const session = useSession();
const free = computed(() => session.plan?.freeSlots ?? 0);
const own = computed(() => projects.value?.filter((p) => !p.sample) ?? []);
const projects = ref<ProjectSummary[] | null>(null);
const error = ref('');
const creating = ref(false);
const showSettings = ref(false);
const confirmDelete = ref<ProjectSummary | null>(null);

const TYPES: { value: ProjectType; label: string; hint: string }[] = [
  { value: 'house', label: 'House', hint: 'Floor plans and a plot' },
  { value: 'apartment', label: 'Apartment', hint: 'Floor plans only' },
  { value: 'commercial', label: 'Commercial', hint: 'Floor plans and a plot' },
];
const TYPE_LABEL = Object.fromEntries(TYPES.map((t) => [t.value, t.label]));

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
    // What can be created and edited may have changed since the page was opened.
    const [list] = await Promise.all([api.listProjects(), session.load()]);
    projects.value = list;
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

const activating = ref(false);
async function makeEditable(p: ProjectSummary) {
  activating.value = true;
  error.value = '';
  try {
    await api.makeEditable(p.id);
    await load();
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    activating.value = false;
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
  <div class="site">
    <AppHeader title="Projects">
      <button type="button" class="btn" @click="showSettings = true">Settings</button>
      <button v-if="free" type="button" class="btn primary" @click="openCreate"><AppIcon name="plus" :size="16" />New project</button>
      <RouterLink v-else-if="session.plan" class="btn primary" to="/subscription">{{ session.plan.active ? 'Add projects' : 'Subscribe' }}</RouterLink>
    </AppHeader>
    <div class="sheets">
      <AppAlert v-if="projects && session.plan && !session.plan.active" tone="warning">
        {{ own.length ? 'You have no active subscription, so your projects are read-only.' : 'You need a subscription to create projects.' }}
        <template #action><RouterLink class="btn" to="/subscription">{{ own.length ? 'Renew' : 'Subscribe' }}</RouterLink></template>
      </AppAlert>
      <AppAlert v-if="error && !creating" tone="danger">{{ error }}</AppAlert>

      <ul v-if="projects === null && !error" class="card-grid" aria-label="Loading">
        <li v-for="i in 3" :key="i" class="card loading"><div class="picture"></div><div class="about"><i class="skeleton"></i><i class="skeleton"></i></div></li>
      </ul>
      <div v-else-if="projects && !projects.length" class="empty-state">
        <AppIcon name="plan" />
        <h2>No projects yet</h2>
        <p>Start with a floor plan image, or draw the walls yourself. Then add the wiring.</p>
        <button v-if="free" type="button" class="btn primary" @click="openCreate">Create your first project</button>
      </div>
      <ul v-else-if="projects" class="card-grid">
        <li v-for="p in projects" :key="p.id" class="card">
          <div class="picture"><PlanPicture v-if="p.preview" :floor="p.preview" /><span v-else>No plan yet</span></div>
          <div v-if="p.sample || !p.editable" class="tags"><span class="badge">{{ p.sample ? 'Sample' : 'Read-only' }}</span></div>
          <div class="about">
            <RouterLink class="cover" :to="`/p/${p.id}`">{{ p.name }}</RouterLink>
            <span class="muted">{{ TYPE_LABEL[p.type] }} · {{ p.floor_count }} {{ p.floor_count === 1 ? 'floor' : 'floors' }}</span>
          </div>
          <div class="foot">
            <span>Edited {{ new Date(p.updated_at).toLocaleDateString() }}</span>
            <span v-if="!p.sample">
              <button v-if="!p.editable && free" type="button" class="btn small" :disabled="activating" @click="makeEditable(p)">Make editable</button>
              <button type="button" class="btn small icon quiet" title="Delete" :aria-label="`Delete ${p.name}`" @click="confirmDelete = p"><AppIcon name="bin" :size="17" /></button>
            </span>
          </div>
        </li>
      </ul>
    </div>

    <AppDialog v-if="creating" title="New project" wide long @close="creating = false" @submit="create">
      <TextField v-model.trim="form.name" label="Name" required maxlength="120" placeholder="e.g. Lake house" v-focus />
      <ChoiceGroup v-model="form.type" label="Type" :options="TYPES" />
      <div class="pair">
        <CountField v-model="form.floorCount" label="Floors" :min="1" :max="100" />
        <LengthInput label="Ceiling height" :value="form.ceiling" :min="1.5" :max="20" :step="0.05" required @change="applyCeiling" />
      </div>
      <template v-if="form.floors.length > 1">
        <h3>Per floor</h3>
        <div v-for="(f, i) in form.floors" :key="i" class="group">
          <TextField v-model.trim="f.name" :label="`Floor ${i + 1}`" required maxlength="60" />
          <LengthInput label="Ceiling height" :value="f.ceilingHeight" :min="1.5" :max="20" :step="0.05" required @change="(m) => (f.ceilingHeight = m ?? f.ceilingHeight)" />
        </div>
      </template>
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <template #action><button class="btn primary" :disabled="submitting">Create project</button></template>
    </AppDialog>

    <AppDialog v-if="confirmDelete" :title="`Delete “${confirmDelete.name}”?`" @close="confirmDelete = null" @submit="remove">
      <p>Its floor plans and wiring are deleted for good.{{ confirmDelete.editable ? ' You can create another project in its place.' : '' }}</p>
      <template #action><button class="btn danger">Delete project</button></template>
    </AppDialog>

    <SettingsDialog v-if="showSettings" @close="showSettings = false" />
  </div>
</template>
