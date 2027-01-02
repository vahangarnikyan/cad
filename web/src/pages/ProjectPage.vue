<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { onBeforeRouteLeave } from 'vue-router';
import AddFloorDialog from '../components/AddFloorDialog.vue';
import PlanCanvas from '../components/PlanCanvas.vue';
import SettingsDialog from '../components/SettingsDialog.vue';
import SideBar from '../components/SideBar.vue';
import SpaceStatus from '../components/SpaceStatus.vue';
import AppAlert from '../components/ui/AppAlert.vue';
import AppIcon from '../components/ui/AppIcon.vue';
import ChoiceGroup from '../components/ui/ChoiceGroup.vue';
import IconButton from '../components/ui/IconButton.vue';
import TabBar from '../components/ui/TabBar.vue';
import type { IconName } from '../components/ui/icons';
import { useEditor, type Mode, type Tool } from '../stores/editor';

/** Loaded when it is first opened: the library behind it is large. */
const SpaceView = defineAsyncComponent({ loader: () => import('../components/SpaceView.vue'), loadingComponent: SpaceStatus, errorComponent: SpaceStatus });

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

/** In 3D only: pieces of walls, floors and ceilings with a finish of their own. */
const CUT = { id: 'cut' as const, label: 'Cut finishes', key: 'C', icon: 'cut' as const };
/** In groups, with a line between them. */
const TOOLS: Record<Mode, { id: Tool; label: string; key: string; icon: IconName }[][]> = {
  plan: [
    [{ id: 'select', label: 'Select', key: 'V', icon: 'select' }],
    [
      { id: 'wall', label: 'Wall', key: 'W', icon: 'wall' },
      { id: 'separator', label: 'Separator', key: 'S', icon: 'separator' },
    ],
    [
      { id: 'column', label: 'Column', key: 'K', icon: 'column' },
      { id: 'beam', label: 'Beam', key: 'B', icon: 'beam' },
      { id: 'stair', label: 'Stairs', key: 'U', icon: 'stairs' },
    ],
    [
      { id: 'door', label: 'Door', key: 'D', icon: 'door' },
      { id: 'window', label: 'Window', key: 'N', icon: 'window' },
      { id: 'roller', label: 'Roller door', key: 'O', icon: 'roller' },
    ],
    [{ id: 'room', label: 'Label', key: 'T', icon: 'label' }],
    [
      { id: 'calibrate', label: 'Scale', key: 'C', icon: 'scale' },
      { id: 'ruler', label: 'Ruler', key: 'R', icon: 'ruler' },
      { id: 'dimension', label: 'Dimension', key: 'L', icon: 'dimension' },
      { id: 'anchor', label: 'Line up', key: 'M', icon: 'lineUp' },
    ],
    [CUT],
  ],
  ceiling: [
    [{ id: 'select', label: 'Select', key: 'V', icon: 'select' }],
    [
      { id: 'ceilingSeparator', label: 'Separator', key: 'S', icon: 'separator' },
      { id: 'beam', label: 'Beam', key: 'B', icon: 'beam' },
    ],
    [{ id: 'ruler', label: 'Ruler', key: 'R', icon: 'ruler' }],
    [CUT],
  ],
  wiring: [
    [{ id: 'select', label: 'Select', key: 'V', icon: 'select' }],
    [
      { id: 'power_entry', label: 'Entry', key: 'E', icon: 'entry' },
      { id: 'generator', label: 'Generator', key: 'P', icon: 'generator' },
      { id: 'main_box', label: 'Main box', key: 'M', icon: 'mainBox' },
      { id: 'local_box', label: 'Local box', key: 'B', icon: 'localBox' },
    ],
    [
      { id: 'socket', label: 'Socket', key: 'S', icon: 'socket' },
      { id: 'light', label: 'Light', key: 'L', icon: 'light' },
      { id: 'fan', label: 'Fan', key: 'A', icon: 'fan' },
      { id: 'switch', label: 'Switch', key: 'K', icon: 'switch' },
    ],
    [
      { id: 'riser', label: 'Riser', key: 'U', icon: 'riser' },
      { id: 'connect', label: 'Connect', key: 'C', icon: 'connect' },
    ],
    [{ id: 'ruler', label: 'Ruler', key: 'R', icon: 'ruler' }],
  ],
  furniture: [
    [{ id: 'select', label: 'Select', key: 'V', icon: 'select' }],
    [
      { id: 'sofa', label: 'Sofa', key: 'S', icon: 'sofa' },
      { id: 'armchair', label: 'Armchair', key: 'A', icon: 'armchair' },
      { id: 'coffeeTable', label: 'Coffee table', key: 'C', icon: 'table' },
      { id: 'tvUnit', label: 'TV unit', key: 'U', icon: 'tvUnit' },
      { id: 'tv', label: 'TV', key: 'T', icon: 'tv' },
    ],
    [
      { id: 'diningTable', label: 'Dining table', key: 'D', icon: 'diningTable' },
      { id: 'chair', label: 'Chair', key: 'H', icon: 'chair' },
      { id: 'kitchen', label: 'Kitchen', key: 'K', icon: 'kitchen' },
    ],
    [
      { id: 'floorLamp', label: 'Floor lamp', key: 'L', icon: 'floorLamp' },
      { id: 'fireplace', label: 'Fireplace', key: 'P', icon: 'fireplace' },
      { id: 'robotStation', label: 'Robot station', key: 'B', icon: 'robotStation' },
    ],
    [{ id: 'ruler', label: 'Ruler', key: 'R', icon: 'ruler' }],
  ],
};
/** Some tools only make sense with more than one floor. */
const usable = (t: { id: Tool }) => (ed.readOnly ? t.id === 'select' || t.id === 'ruler' : (t.id !== 'riser' && t.id !== 'anchor') || (ed.project?.floors.length ?? 0) > 1);
/** Those that also work in 3D. */
const IN_SPACE: Tool[] = ['select', 'door', 'window', 'roller', 'cut'];
const tools = computed(() => TOOLS[ed.mode].map((group) => group.filter((t) => (ed.space ? IN_SPACE.includes(t.id) : t.id !== 'cut'))).map((group) => group.filter(usable)).filter((group) => group.length));

const PLOT = 'plot';
const tabs = computed(() => [...(hasPlot.value ? [{ value: PLOT, label: 'Plot' }] : []), ...ed.project!.floors.map((f) => ({ value: f.id, label: f.name }))]);
function openTab(id: string) {
  if (id === PLOT) ed.showPlot = true;
  else ed.setFloor(id);
}
const STEPS = [
  { value: 'plan' as const, label: '1 · Plan' },
  { value: 'ceiling' as const, label: '2 · Ceiling' },
  { value: 'wiring' as const, label: '3 · Wiring' },
  { value: 'furniture' as const, label: '4 · Furniture' },
];
const VIEWS = [
  { value: false, label: '2D' },
  { value: true, label: '3D' },
];
const SAVE_TEXT = { saved: 'Saved', dirty: 'Unsaved changes', saving: 'Saving…', error: 'Save failed' };

// ---- plot
const plotBusy = ref(false);
function onPlotFile(e: Event) {
  const input = e.target as HTMLInputElement;
  void uploadPlot(input.files?.[0]);
  input.value = '';
}
const plotOver = ref(false);
async function uploadPlot(file?: File) {
  plotOver.value = false;
  if (!file || plotBusy.value) return;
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
  <div v-if="error" class="site"><div class="sheets lone">
    <AppAlert tone="danger">{{ error }}</AppAlert>
    <div><RouterLink class="btn" to="/">Back to projects</RouterLink></div>
  </div></div>
  <div v-else-if="!ed.project" class="site"><p class="muted lone">Loading…</p></div>
  <div v-else class="editor">
    <header class="topbar">
      <RouterLink class="btn icon quiet" to="/" aria-label="All projects"><AppIcon name="back" /><span class="tip below start" aria-hidden="true">All projects</span></RouterLink>
      <strong class="name" :title="ed.project.name">{{ ed.project.name }}</strong>
      <TabBar label="Floors" :tabs="tabs" :model-value="ed.showPlot ? PLOT : ed.activeFloorId ?? ''" @update:model-value="openTab">
        <button v-if="!ed.readOnly" type="button" class="btn icon quiet" title="Add a floor" aria-label="Add a floor" @click="addingFloor = true"><AppIcon name="plus" /></button>
      </TabBar>
      <span class="space"></span>
      <template v-if="!ed.showPlot">
        <ChoiceGroup label="Step" :options="STEPS" :model-value="ed.mode" @update:model-value="ed.setMode" />
        <ChoiceGroup label="View" :options="VIEWS" :model-value="ed.space" @update:model-value="ed.setSpace" />
        <div v-if="!ed.readOnly" class="group" role="group" aria-label="Undo and redo">
          <IconButton icon="undo" label="Undo" keys="Ctrl Z" :disabled="!ed.canUndo" @click="ed.undo()" />
          <IconButton icon="redo" label="Redo" keys="Ctrl Y" :disabled="!ed.canRedo" @click="ed.redo()" />
        </div>
      </template>
      <template v-if="ed.readOnly">
        <span class="badge" title="You can look around, measure and read the lists, but not change anything.">{{ ed.project.sample ? 'Sample, read-only' : 'Read-only' }}</span>
        <RouterLink class="btn" to="/subscription">{{ ed.project.sample ? 'Subscribe' : 'Make editable' }}</RouterLink>
      </template>
      <span v-else class="saved" :class="{ danger: ed.saveState === 'error', busy: ed.saveState === 'saving' }" role="status">
        <AppIcon v-if="ed.saveState === 'saved' || ed.saveState === 'error'" :name="ed.saveState === 'saved' ? 'tick' : 'close'" :size="16" />
        <i v-else class="dot"></i>{{ SAVE_TEXT[ed.saveState] }}
      </span>
      <IconButton class="quiet" icon="settings" label="Settings" tip="below end" @click="showSettings = true" />
    </header>

    <div v-if="ed.showPlot" class="plot">
      <p class="hint">Site plot for this {{ ed.project.type === 'house' ? 'house' : 'building' }}. Placing the building on the plot comes in a later step.</p>
      <img v-if="ed.project.plot_file" :src="`/uploads/${ed.project.plot_file}`" alt="Plot plan" />
      <label v-if="!ed.readOnly" class="upload" :class="{ over: plotOver, large: !ed.project.plot_file }" @dragover.prevent="plotOver = true" @dragleave="plotOver = false" @drop.prevent="uploadPlot($event.dataTransfer?.files[0])">
        <AppIcon name="upload" />
        <strong>{{ plotBusy ? 'Uploading…' : ed.project.plot_file ? 'Replace the plot' : 'Upload the site plot' }}</strong>
        <span class="hint">Drop a file here or click to choose one. PNG, JPEG, WebP or PDF</span>
        <input type="file" accept="image/png,image/jpeg,image/webp,application/pdf" :disabled="plotBusy" @change="onPlotFile" />
      </label>
      <p v-else-if="!ed.project.plot_file" class="muted">No plot uploaded yet.</p>
    </div>

    <div v-else-if="ed.floor" class="workspace">
      <div v-if="!ed.space || (ed.mode !== 'wiring' && ed.mode !== 'furniture' && !ed.readOnly)" class="toolbar" role="toolbar" aria-orientation="vertical" :aria-label="{ plan: 'Plan tools', ceiling: 'Ceiling tools', wiring: 'Wiring tools', furniture: 'Furniture tools' }[ed.mode]">
        <template v-for="(group, i) in tools" :key="ed.mode + i">
          <hr v-if="i" />
          <button v-for="t in group" :key="t.id" type="button" class="tool" :aria-pressed="ed.tool === t.id" :aria-keyshortcuts="t.key" :title="`${t.label} (${t.key})`" @click="ed.setTool(t.id)">
            <AppIcon :name="t.icon" /><span>{{ t.label }}</span>
          </button>
        </template>
      </div>
      <SpaceView v-if="ed.space" />
      <PlanCanvas v-else :key="ed.floor.id" />
      <SideBar />
    </div>

    <AddFloorDialog v-if="addingFloor" @close="addingFloor = false" />
    <SettingsDialog v-if="showSettings" @close="showSettings = false" />
    <div class="toasts"><AppAlert v-if="ed.notice" :key="ed.notice.text" :tone="ed.notice.kind === 'error' ? 'danger' : 'info'" closable @close="ed.notice = null">{{ ed.notice.text }}</AppAlert></div>
  </div>
</template>
