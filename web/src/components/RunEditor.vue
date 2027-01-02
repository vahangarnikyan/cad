<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import type { RunField } from '../lib/furniture/kit/model';
import { trianglesIn } from '../lib/furniture/kit/pieces';
import { addBeside, beside, canRemove, canSplit, changeKind, inLine, kindOf, layRun, moveLine, removeUnit, samePlace, setWidth, soundRun, splitUnit, swap, unitAt, valuesOf, withUnit, type Place, type Placed, type Row } from '../lib/furniture/kit/runs';
import { drawPicture } from '../lib/picture';
import { lengthText } from '../lib/units';
import { useEditor } from '../stores/editor';
import type { FurnitureValues, Run } from '../types';
import FurnitureField from './FurnitureField.vue';
import LengthInput from './LengthInput.vue';
import AppAlert from './ui/AppAlert.vue';
import SelectField from './ui/SelectField.vue';

/** One side of a kitchen from in front, as wide as there is room, and what can be done with its sections. values: those of all of it. large: in a window of its own. */
const props = defineProps<{ field: RunField & { key: string }; values: FurnitureValues; large?: boolean }>();
const chosen = defineModel<Place>('chosen', { required: true });
const emit = defineEmits<{ change: [run: Run] }>();
const ed = useEditor();
const len = (m: number) => lengthText(m, ed.prefs.units);
const rows = computed(() => props.field.rows);
const run = computed(() => props.values[props.field.key] as Run);
/** While a line is dragged, only the picture changes. */
const draft = shallowRef<Run | null>(null);
const view = computed(() => props.field.view(draft.value ? { ...props.values, [props.field.key]: draft.value } : props.values));
const laid = computed(() => view.value.laid);

// ---- the picture
const canvas = ref<HTMLCanvasElement>();
const box = ref<HTMLElement>();
const room = ref({ width: 270, height: 200 });
const measure = () => {
  if (box.value?.clientWidth) room.value = { width: box.value.clientWidth, height: Math.round(window.innerHeight * 0.5) };
};
const observer = new ResizeObserver(measure);
onMounted(() => observer.observe(box.value!));
onBeforeUnmount(() => observer.disconnect());
/** Those that are not hidden. */
const units = computed(() => laid.value.units.filter((u) => !view.value.hidden?.includes(u.row)));
const height = computed(() => Math.max(...units.value.map((u) => view.value.z[u.row][1]), ...view.value.parts.map((p) => p.rings[p.rings.length - 1].z)));
/** Pixels per meter. */
const k = computed(() => Math.min(room.value.width / view.value.length, room.value.height / height.value));
const size = computed(() => [Math.floor(view.value.length * k.value), Math.floor(height.value * k.value)]);
/** How much finer it is drawn, for smooth edges: less when it is large, as it is drawn again while a line is dragged. */
const fine = computed(() => Math.min(3, Math.max(1, Math.sqrt(1.5e6 / (size.value[0] * size.value[1])))));
const draw = () => drawPicture(canvas.value, view.value.parts.map((p) => ({ color: p.color, opacity: p.opacity, triangles: trianglesIn(p) })), { x: 0, y: 1, z: 0 }, { width: view.value.length, height: height.value });
onMounted(draw);
watch([() => JSON.stringify(draft.value ?? props.values), size], draw, { flush: 'post' });
const rectOf = (u: Placed) => {
  const [low, high] = view.value.z[u.row];
  return { x: u.x[0] * k.value, width: (u.x[1] - u.x[0]) * k.value, y: (height.value - high) * k.value, height: (high - low) * k.value };
};
const keyOf = (u: Place) => `${u.block}.${u.row}.${u.index}`;
const sections = computed(() => units.value.map((u) => ({ u, key: keyOf(u), rect: rectOf(u), label: `${kindOf(rows.value, u.row, u.unit).label}, ${len(u.x[1] - u.x[0])}` })));
const lines = computed(() => sections.value.filter(({ u }) => beside(laid.value, u, 1)).map(({ u, key, rect }) => {
  // Beside something tall, as high as what is not.
  const next = rectOf(beside(laid.value, u, 1)!);
  const low = next.height < rect.height ? next : rect;
  // Leaves most of a narrow one to be clicked.
  const wide = Math.min(10, Math.min(next.width, rect.width) / 3);
  return { u, key, rect: { x: rect.x + rect.width - wide / 2, width: wide, y: low.y, height: low.height } };
}));
const widths = computed(() => sections.value.filter(({ u }) => u.row !== 'upper').map(({ u, key, rect }) => ({ key, left: rect.x, width: rect.width, text: rect.width > 26 ? len(u.x[1] - u.x[0]).replace(/ .*/, '') : '' })));

// ---- the one that is selected. Undo can take it away.
const at = computed(() => units.value.find((u) => samePlace(u, chosen.value)) ?? units.value[0]);
const kind = computed(() => kindOf(rows.value, at.value.row, at.value.unit));
const own = computed(() => valuesOf(at.value));
const fields = computed(() => kind.value.fields.filter((f) => !f.when || f.when(own.value)));
const kinds = computed(() => (at.value.row === 'upper' ? (['upper'] as const) : (['lower', 'tall'] as const)).flatMap((row) => rows.value[row].map((x) => ({ value: `${row}:${x.id}`, label: x.label, ...(row === 'tall' && { detail: 'Floor to top' }) }))));
const line = computed(() => inLine(laid.value, at.value));
const index = computed(() => line.value.findIndex((u) => samePlace(u, at.value)));

/** Afterwards, the one that is so far along in its row is selected. */
function change(next: Run, to = index.value) {
  const sound = soundRun(rows.value, next);
  if (!sound) return;
  const { row, block } = at.value;
  emit('change', sound);
  const all = layRun(sound, rows.value, view.value.length);
  const now = row === 'upper' ? inLine(all, { block, row, index: 0 }) : inLine(all, { block: 0, row: 'lower', index: 0 });
  const u = now[Math.min(to, now.length - 1)];
  if (u) chosen.value = { block: u.block, row: u.row, index: u.index };
}
function setKind(value: string) {
  const [row, id] = value.split(':');
  change(changeKind(run.value, rows.value, laid.value, at.value, row as Row, id));
}
const setValue = (key: string, value: number | string | boolean | null) => value !== null && value !== '' && change(withUnit(run.value, at.value, { ...at.value.unit, values: { ...at.value.unit.values, [key]: value } }));
const add = (by: 1 | -1) => change(addBeside(run.value, rows.value, at.value, by), index.value + (by > 0 ? 1 : 0));
const shift = (by: 1 | -1) => change(swap(run.value, laid.value, at.value, by), index.value + by);

// ---- dragging the line between two
const svg = ref<SVGSVGElement>();
const moving = shallowRef<{ u: Placed; was: typeof laid.value } | null>(null);
function onLineDown(e: PointerEvent, u: Placed) {
  if (e.button !== 0 || ed.readOnly) return;
  moving.value = { u, was: laid.value };
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
}
function onLineMove(e: PointerEvent) {
  const m = moving.value;
  if (!m || !svg.value) return;
  const r = svg.value.getBoundingClientRect();
  const x = ((e.clientX - r.left) / r.width) * view.value.length;
  // To the centimeter.
  draft.value = soundRun(rows.value, moveLine(run.value, rows.value, m.was, m.u, Math.round((x - m.u.x[0]) * 100) / 100)) ?? null;
}
function onLineUp(drop: boolean) {
  const next = draft.value;
  moving.value = draft.value = null;
  if (next && !drop && JSON.stringify(next) !== JSON.stringify(run.value)) emit('change', next);
}
const auto = computed(() => at.value.unit.width === undefined);
const checked = (e: Event) => (e.target as HTMLInputElement).checked;
</script>

<template>
  <div :class="large ? 'run-large' : 'run-small'">
  <div class="run-view">
    <div ref="box"></div>
    <div :style="{ width: size[0] + 'px', height: size[1] + 'px' }">
      <canvas ref="canvas" :width="Math.round(size[0] * fine)" :height="Math.round(size[1] * fine)" aria-hidden="true"></canvas>
      <svg ref="svg" class="window-picture edit" :width="size[0]" :height="size[1]" :viewBox="`0 0 ${size[0]} ${size[1]}`" role="group" aria-label="Sections, from in front">
        <rect v-for="s in sections" :key="s.key" class="pick" v-bind="s.rect" role="button" tabindex="0" :aria-label="s.label" :aria-pressed="samePlace(s.u, at)" @click="chosen = s.u" @keydown.enter.prevent="chosen = s.u" @keydown.space.prevent="chosen = s.u"><title>{{ s.label }}</title></rect>
        <rect class="pick selected" v-bind="rectOf(at)" pointer-events="none" />
        <template v-if="!ed.readOnly">
          <rect v-for="l in lines" :key="l.key" class="bar x" :class="{ moving: moving && samePlace(moving.u, l.u) }" v-bind="l.rect" @pointerdown="onLineDown($event, l.u)" @pointermove="onLineMove" @pointerup="onLineUp(false)" @pointercancel="onLineUp(true)" />
        </template>
      </svg>
    </div>
    <div class="widths" aria-hidden="true" :style="{ width: size[0] + 'px' }"><span v-for="w in widths" :key="w.key" :style="{ left: w.left + 'px', width: w.width + 'px' }">{{ w.text }}</span></div>
  </div>
  <AppAlert v-if="laid.over.lower > 0.001" tone="warning">The sections are {{ len(laid.over.lower) }} too wide for this side, and are drawn narrower. Make one narrower or remove one.</AppAlert>
  <AppAlert v-if="laid.over.upper > 0.001 && !view.hidden?.includes('upper')" tone="warning">The uppers are {{ len(laid.over.upper) }} too wide for their place, and are drawn narrower.</AppAlert>
  <p v-if="laid.free > 0.001" class="hint">{{ len(laid.free) }} is left at the right end, and is closed with a panel. Set a section to auto to fill it.</p>

  <SelectField label="Selected section" :options="kinds" :model-value="`${at.row}:${at.unit.kind}`" @update:model-value="setKind" />
  <LengthInput :key="`${keyOf(at)} ${auto}`" label="Section width" :value="+(at.x[1] - at.x[0]).toFixed(3)" :min="kind.range[0]" :max="kind.range[1]" :step="0.05" @change="(m) => m !== null && change(setWidth(run, laid, at, m))" />
  <label class="check"><input type="checkbox" aria-label="Section width: a share of what is left" :checked="auto" @change="change(setWidth(run, laid, at, checked($event) ? null : at.x[1] - at.x[0]))" /><span>Auto: a share of what is left</span></label>
  <FurnitureField v-for="f in fields" :key="`${keyOf(at)} ${f.key}`" :field="f" :values="own" @set="setValue(f.key, $event)" />
  <div v-if="!ed.readOnly" class="buttons">
    <button type="button" class="btn small" @click="add(-1)">Add to the left</button>
    <button type="button" class="btn small" @click="add(1)">Add to the right</button>
    <button type="button" class="btn small" :disabled="!canSplit(rows, laid, at)" @click="change(splitUnit(run, rows, laid, at))">Split</button>
    <button type="button" class="btn small" :disabled="index === 0" @click="shift(-1)">Move left</button>
    <button type="button" class="btn small" :disabled="index === line.length - 1" @click="shift(1)">Move right</button>
    <button type="button" class="btn small quiet" :disabled="!canRemove(laid, at)" @click="change(removeUnit(run, at), Math.max(0, index - 1))">Remove section</button>
  </div>
  </div>
</template>
