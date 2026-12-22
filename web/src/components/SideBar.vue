<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { elementName } from '../lib/wiring';
import { useEditor } from '../stores/editor';
import BoxPanel from './BoxPanel.vue';
import SidePanel from './SidePanel.vue';

/** The sidebar: Properties, which are always there, and panels that were opened, as tabs. */
const ed = useEditor();
const root = ref<HTMLElement>();
const titleOf = (p: (typeof ed.openPanels)[number]) => elementName(p.on.design, p.el) + (p.on.id === ed.activeFloorId ? '' : ` (${p.on.name})`);
// A value that is still being typed in counts, also when its tab goes to the back.
watch(
  () => ed.frontPanel?.id,
  () => {
    const active = document.activeElement as HTMLElement | null;
    if (active && root.value?.querySelector('.side-content')?.contains(active)) active.blur();
  },
  { flush: 'sync' },
);

// ---- width: automatic until it is dragged, apart for Properties and the panels
const WIDTH_KEY = 'area53.side';
type Kind = 'properties' | 'panel';
const AUTO = 300;
const MIN: Record<Kind, number> = { properties: 280, panel: 400 };
/** The toolbar, and what the plan keeps in any case. */
const REST = 76 + 300;
const own = reactive<Partial<Record<Kind, number>>>(load());
function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(WIDTH_KEY) || '{}');
    return Object.fromEntries(Object.entries(saved).filter(([k, v]) => k in MIN && Number.isFinite(v)));
  } catch {
    return {};
  }
}
watch(own, (v) => localStorage.setItem(WIDTH_KEY, JSON.stringify(v)));
const screen = ref(window.innerWidth);
const onResize = () => (screen.value = window.innerWidth);
onMounted(() => window.addEventListener('resize', onResize));
onBeforeUnmount(() => window.removeEventListener('resize', onResize));
/** What the panel in front needs to show everything. */
const need = ref(0);
const kind = computed<Kind>(() => (ed.frontPanel ? 'panel' : 'properties'));
const most = computed(() => Math.max(MIN.properties, screen.value - REST));
const width = computed(() => {
  const auto = kind.value === 'panel' ? Math.min(need.value, screen.value * 0.6) : AUTO;
  return Math.round(Math.min(most.value, Math.max(MIN[kind.value], own[kind.value] ?? auto)));
});
const setWidth = (w: number) => (own[kind.value] = Math.round(Math.min(most.value, Math.max(MIN[kind.value], w))));
let grip: { x: number; width: number } | null = null;
function onDown(e: PointerEvent) {
  if (e.button !== 0) return;
  (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  grip = { x: e.clientX, width: width.value };
}
const onMove = (e: PointerEvent) => grip && e.clientX !== grip.x && setWidth(grip.width + grip.x - e.clientX);
const onUp = () => (grip = null);
</script>

<template>
  <aside ref="root" class="side" :style="{ width: width + 'px' }">
    <div
      class="side-edge"
      role="separator"
      aria-orientation="vertical"
      aria-label="Width of the sidebar"
      :aria-valuenow="width"
      :aria-valuemin="MIN[kind]"
      :aria-valuemax="most"
      tabindex="0"
      title="Drag to change the width · double-click for automatic"
      @pointerdown="onDown"
      @pointermove="onMove"
      @pointerup="onUp"
      @pointercancel="onUp"
      @dblclick="delete own[kind]"
      @keydown.left.prevent="setWidth(width + 20)"
      @keydown.right.prevent="setWidth(width - 20)"
    ></div>
    <div v-if="ed.openPanels.length" class="panel-tabs" role="tablist" aria-label="Panels">
      <div class="panel-tab" :class="{ active: !ed.frontPanel }">
        <button type="button" role="tab" :aria-selected="!ed.frontPanel" @click="ed.showPanel(null)">Properties</button>
      </div>
      <div v-for="p in ed.openPanels" :key="p.id" class="panel-tab" :class="{ active: ed.frontPanel?.id === p.id }" @mousedown.middle.prevent @auxclick.middle="ed.closePanel(p.id)">
        <button type="button" role="tab" :aria-selected="ed.frontPanel?.id === p.id" :title="titleOf(p)" @click="ed.showPanel(p.id)">{{ titleOf(p) }}</button>
        <button type="button" class="close" title="Close" :aria-label="`Close ${titleOf(p)}`" @click="ed.closePanel(p.id)">×</button>
      </div>
    </div>
    <div class="side-content">
      <!-- Kept behind a panel, so that a running detection and what was typed in stay. -->
      <SidePanel v-show="!ed.frontPanel" />
      <BoxPanel v-if="ed.frontBox" :key="ed.frontBox.id" :box="ed.frontBox" @need="(w) => (need = w)" />
    </div>
  </aside>
</template>
