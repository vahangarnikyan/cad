<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import AddFloorDialog from '../components/AddFloorDialog.vue';
import PlanCanvas from '../components/PlanCanvas.vue';
import SettingsDialog from '../components/SettingsDialog.vue';
import SideBar from '../components/SideBar.vue';
import { useEditor, type Tool } from '../stores/editor';

const props = defineProps<{ id: string }>();
const ed = useEditor();
const error = ref('');
const showSettings = ref(false);
const addingFloor = ref(false);

async function load() {
  error.value = '';
  try {
    await ed.load(props.id);
  } catch (err) {
    error.value = (err as Error).message;
  }
}
onMounted(load);
watch(() => props.id, load);
onBeforeRouteLeave(() => ed.flush());
const beforeUnload = () => void ed.flush();
onMounted(() => window.addEventListener('beforeunload', beforeUnload));
onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload));

const hasPlot = computed(() => ed.project?.type !== 'apartment');

const TOOLS: Record<'plan' | 'wiring', { id: Tool; label: string; key: string; glyph: string }[]> = {
  plan: [
    { id: 'select', label: 'Select', key: 'V', glyph: '↖' },
    { id: 'wall', label: 'Wall', key: 'W', glyph: '▬' },
    { id: 'separator', label: 'Separator', key: 'S', glyph: '┆' },
    { id: 'door', label: 'Door', key: 'D', glyph: '🚪' },
    { id: 'window', label: 'Window', key: 'N', glyph: '🪟' },
    { id: 'roller', label: 'Roller door', key: 'O', glyph: '▤' },
    { id: 'room', label: 'Label', key: 'T', glyph: 'T' },
    { id: 'calibrate', label: 'Scale', key: 'C', glyph: '↔' },
    { id: 'ruler', label: 'Ruler', key: 'R', glyph: '📏' },
    { id: 'dimension', label: 'Dimension', key: 'L', glyph: '⟷' },
    { id: 'anchor', label: 'Line up', key: 'M', glyph: '⌖' },
  ],
  wiring: [
    { id: 'select', label: 'Select', key: 'V', glyph: '↖' },
    { id: 'power_entry', label: 'Entry', key: 'E', glyph: '⚡' },
    { id: 'main_box', label: 'Main box', key: 'M', glyph: '▮' },
    { id: 'local_box', label: 'Local box', key: 'B', glyph: '▢' },
    { id: 'socket', label: 'Socket', key: 'S', glyph: '◗' },
    { id: 'light', label: 'Light', key: 'L', glyph: '⊗' },
    { id: 'fan', label: 'Fan', key: 'A', glyph: '✣' },
    { id: 'switch', label: 'Switch', key: 'K', glyph: '⏻' },
    { id: 'riser', label: 'Riser', key: 'U', glyph: '↕' },
    { id: 'connect', label: 'Connect', key: 'C', glyph: '⤳' },
    { id: 'ruler', label: 'Ruler', key: 'R', glyph: '📏' },
  ],
};
/** Some tools only make sense with more than one floor. */
const tools = computed(() => TOOLS[ed.mode].filter((t) => (t.id !== 'riser' && t.id !== 'anchor') || (ed.project?.floors.length ?? 0) > 1));
const SAVE_TEXT = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' };

// ---- plot
const plotInput = ref<HTMLInputElement>();
const plotBusy = ref(false);
async function onPlotFile(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!file) return;
  plotBusy.value = true;
  try {
    await ed.uploadPlot(file);
  } catch (err) {
    ed.flash((err as Error).message, 'error');
  } finally {
    plotBusy.value = false;
  }
}
</script>

<template>
  <div v-if="error" class="page">
    <p class="callout error">{{ error }}</p>
    <RouterLink class="btn" to="/">Back to projects</RouterLink>
  </div>
  <div v-else-if="!ed.project" class="page"><p class="muted">Loading…</p></div>
  <div v-else class="editor">
    <header class="topbar">
      <RouterLink class="back" to="/" title="All projects">←</RouterLink>
      <strong class="title">{{ ed.project.name }}</strong>
      <nav class="tabs">
        <button v-if="hasPlot" :class="{ active: ed.showPlot }" @click="ed.showPlot = true">Plot</button>
        <button v-for="f in ed.project.floors" :key="f.id" :class="{ active: !ed.showPlot && f.id === ed.activeFloorId }" @click="ed.setFloor(f.id)">{{ f.name }}</button>
      </nav>
      <button class="btn icon ghost" title="Add floor" aria-label="Add floor" @click="addingFloor = true">+</button>
      <div class="spacer"></div>
      <template v-if="!ed.showPlot">
        <div class="segmented stage">
          <button :class="{ active: ed.mode === 'plan' }" @click="ed.setMode('plan')">1 · Plan</button>
          <button :class="{ active: ed.mode === 'wiring' }" @click="ed.setMode('wiring')">2 · Wiring</button>
        </div>
        <button class="btn icon" title="Undo (Ctrl+Z)" :disabled="!ed.canUndo" @click="ed.undo()">↶</button>
        <button class="btn icon" title="Redo (Ctrl+Y)" :disabled="!ed.canRedo" @click="ed.redo()">↷</button>
      </template>
      <span class="save" :class="ed.saveState">{{ SAVE_TEXT[ed.saveState] }}</span>
      <button class="btn" title="Settings" @click="showSettings = true">⚙ Settings</button>
    </header>

    <div v-if="ed.showPlot" class="plot">
      <input ref="plotInput" type="file" accept="image/png,image/jpeg,image/webp,application/pdf" hidden @change="onPlotFile" />
      <div class="plot-bar">
        <span class="muted">Site plot for this {{ ed.project.type === 'house' ? 'house' : 'building' }}. Placing the building on the plot comes in a later step.</span>
        <button class="btn" :disabled="plotBusy" @click="plotInput?.click()">{{ plotBusy ? 'Uploading…' : ed.project.plot_file ? 'Replace plot' : 'Upload plot' }}</button>
      </div>
      <div class="plot-view">
        <img v-if="ed.project.plot_file" :src="`/uploads/${ed.project.plot_file}`" alt="Plot plan" />
        <p v-else class="muted">No plot uploaded yet (PNG, JPEG, WebP or PDF).</p>
      </div>
    </div>

    <div v-else-if="ed.floor" class="workspace">
      <nav class="toolbar">
        <button v-for="t in tools" :key="t.id" :class="{ active: ed.tool === t.id }" :title="`${t.label} (${t.key})`" @click="ed.setTool(t.id)">
          <span class="glyph">{{ t.glyph }}</span>
          <span>{{ t.label }}</span>
        </button>
      </nav>
      <PlanCanvas :key="ed.floor.id" />
      <SideBar />
    </div>

    <AddFloorDialog v-if="addingFloor" @close="addingFloor = false" />
    <SettingsDialog v-if="showSettings" @close="showSettings = false" />
    <div v-if="ed.notice" class="toast" :class="ed.notice.kind" role="status">{{ ed.notice.text }}</div>
  </div>
</template>
