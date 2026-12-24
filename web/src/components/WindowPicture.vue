<script setup lang="ts">
import { computed, ref, useId } from 'vue';
import type { Box } from '../lib/arch';
import { lengthText } from '../lib/units';
import { GLASS_COLOR, LEAST_SECTION, openingMarks, windowShape, type Path, type PlacedBar } from '../lib/windows';
import { useEditor } from '../stores/editor';
import type { Pt, WindowGlass, WindowType } from '../types';

/**
 * A window from the front, to scale. Its layout is from the left as seen from inside, so from outside everything is mirrored.
 * room: pixels that it may take. sizes: with its measures around it. marks: how it opens, also without those. edit: sections can be selected and bars dragged.
 */
const props = withDefaults(
  defineProps<{ look: Pick<WindowType, 'layout' | 'profile' | 'inside' | 'outside' | 'panes' | 'board' | 'ledge'>; width: number; height: number; arch?: number; side?: 'inside' | 'outside'; room?: [number, number]; sizes?: boolean; marks?: boolean; edit?: boolean; selected?: Path | null }>(),
  { arch: 0, side: 'inside', room: () => [270, 250], selected: null },
);
const emit = defineEmits<{ select: [path: Path]; bar: [path: Path, index: number, share: number, done: boolean] }>();
const ed = useEditor();
const id = useId();
const shape = computed(() => windowShape(props.look, props.width, props.height, props.arch));
const MARGIN = { left: 46, bottom: 44 };
/** Pixels per meter. */
const k = computed(() => {
  const [w, h] = props.sizes ? [props.room[0] - MARGIN.left, props.room[1] - MARGIN.bottom] : props.room;
  return Math.min(w / props.width, h / props.height);
});
const [w, h] = [computed(() => props.width * k.value), computed(() => props.height * k.value)];
const outside = computed(() => props.side === 'outside');
const px = (x: number) => (outside.value ? props.width - x : x) * k.value;
const py = (y: number) => (props.height - y) * k.value;
const at = (p: Pt) => `${px(p.x).toFixed(2)},${py(p.y).toFixed(2)}`;
const line = (points: Pt[]) => 'M' + points.map(at).join('L');
const rect = ({ x1, x2, y1, y2 }: Box) => ({ x: Math.min(px(x1), px(x2)), y: py(y2), width: (x2 - x1) * k.value, height: (y2 - y1) * k.value });
const color = computed(() => (outside.value ? props.look.outside : props.look.inside));

const glassColor = (g: WindowGlass) => (g === 'panel' ? color.value : GLASS_COLOR[g].color);
const sections = computed(() =>
  shape.value.sections.map((s) => ({
    ...s,
    key: s.path.join('.'),
    opens: s.section.opens !== 'fixed',
    outer: line(s.outline) + 'Z',
    inner: line(s.glass) + 'Z',
    fill: glassColor(s.section.glass),
    shiny: s.section.glass !== 'panel' && s.section.glass !== 'frosted',
    marks: openingMarks(s).map(line).join(''),
    // Towards who looks at it: a full line.
    away: !!s.section.outward !== outside.value && !s.section.opens.startsWith('slide'),
    grip: !outside.value && s.handle ? rect(s.handle) : null,
  })),
);
const sill = computed(() => {
  const on = outside.value ? props.look.ledge : props.look.board;
  const deep = 0.025 * k.value;
  return on ? { x: -4, y: h.value - (props.sizes ? 0 : deep), width: w.value + 8, height: Math.max(2, deep) } : null;
});

// ---- measures: of the whole window, and of the sections along the bottom and the left as they are seen
const text = (m: number) => lengthText(m, ed.prefs.units);
const LEAST_TEXT = { x: 34, y: 15 };
const cuts = (dir: 'x' | 'y') => {
  const all = shape.value.sections.filter(({ box }) => (dir === 'x' ? box.y1 < 1e-6 : outside.value ? box.x2 > props.width - 1e-6 : box.x1 < 1e-6)).map(({ box }) => (dir === 'x' ? [box.x1, box.x2] : [box.y1, box.y2]));
  return all.length > 1 ? all.map(([from, to]) => ({ mid: dir === 'x' ? px((from + to) / 2) : py((from + to) / 2), from: dir === 'x' ? px(from) : py(from), to: dir === 'x' ? px(to) : py(to), text: (to - from) * k.value >= LEAST_TEXT[dir] ? text(to - from).replace(/ .*/, '') : '' })) : [];
};
const measures = computed(() => (props.sizes ? { x: cuts('x'), y: cuts('y') } : null));

// ---- bars
const svg = ref<SVGSVGElement>();
const moving = ref<{ bar: Pick<PlacedBar, 'path' | 'index' | 'dir' | 'within'>; start: number } | null>(null);
const barKey = (b: Pick<PlacedBar, 'path' | 'index'>) => [...b.path, b.index].join('.');
const bars = computed(() =>
  shape.value.bars.map((b) => {
    const r = rect(b.box);
    // Thin ones can still be grabbed.
    const more = Math.max(0, 12 - (b.dir === 'x' ? r.width : r.height)) / 2;
    return { ...b, key: barKey(b), rect: b.dir === 'x' ? { ...r, x: r.x - more, width: r.width + 2 * more } : { ...r, y: r.y - more, height: r.height + 2 * more } };
  }),
);
function onBarDown(e: PointerEvent, bar: PlacedBar) {
  if (e.button !== 0) return;
  // Where the part before the bar begins, as a share of the split.
  const first = shape.value.bars.find((b) => b.index === bar.index - 1 && b.path.join() === bar.path.join());
  const size = bar.dir === 'x' ? bar.within.x2 - bar.within.x1 : bar.within.y2 - bar.within.y1;
  const start = !first ? 0 : bar.dir === 'x' ? ((first.box.x1 + first.box.x2) / 2 - bar.within.x1) / size : (bar.within.y2 - (first.box.y1 + first.box.y2) / 2) / size;
  moving.value = { bar: { path: bar.path, index: bar.index, dir: bar.dir, within: bar.within }, start };
  (e.currentTarget as Element).setPointerCapture(e.pointerId);
}
function onBarMove(e: PointerEvent, done = false) {
  const m = moving.value;
  if (!m || !svg.value) return;
  const r = svg.value.getBoundingClientRect();
  const box = svg.value.viewBox.baseVal;
  const zoom = box.width / r.width;
  const { bar: { dir, within, path, index } } = m;
  const [x, y] = [((e.clientX - r.left) * zoom + box.x) / k.value, props.height - ((e.clientY - r.top) * zoom + box.y) / k.value];
  const [from, size] = dir === 'x' ? [(outside.value ? props.width - x : x) - within.x1, within.x2 - within.x1] : [within.y2 - y, within.y2 - within.y1];
  // To the centimeter.
  const share = Math.round((from - m.start * size) * 100) / 100 / size;
  if (done) moving.value = null;
  emit('bar', path, index, Math.max(LEAST_SECTION / size, share), done);
}
</script>

<template>
  <svg
    ref="svg"
    class="window-picture"
    :class="{ edit }"
    :viewBox="sizes ? `${-MARGIN.left} -2 ${w + MARGIN.left + 6} ${h + MARGIN.bottom + 2}` : `-1 -1 ${w + 2} ${h + 2}`"
    :width="sizes ? w + MARGIN.left + 6 : w + 2"
    :height="sizes ? h + MARGIN.bottom + 2 : h + 2"
    :role="edit ? 'group' : 'img'"
    :aria-label="`Window from ${side}, ${text(width)} × ${text(height)}`"
  >
    <defs><linearGradient :id="id" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5" /><stop offset=".45" stop-color="#fff" stop-opacity=".08" /><stop offset="1" stop-color="#fff" stop-opacity=".22" /></linearGradient></defs>
    <path class="line-edge" :d="line(shape.outline) + 'Z'" :fill="color" />
    <g v-for="s in sections" :key="s.key">
      <path v-if="s.opens" class="line-edge" :d="s.outer" :fill="color" />
      <path class="line-edge" :d="s.inner" :fill="s.fill" />
      <path v-if="s.shiny" :d="s.inner" :fill="`url(#${id})`" />
      <template v-if="sizes || marks">
        <path v-if="s.marks" class="marks" :class="{ away: s.away }" :d="s.marks" />
        <rect v-if="s.grip && sizes" class="line-edge" v-bind="s.grip" rx="1.5" fill="#8f989c" />
      </template>
    </g>
    <rect v-if="sill" class="line-edge sill" v-bind="sill" :fill="color" />
    <template v-if="edit">
      <path
        v-for="s in sections"
        :key="s.key"
        class="pick"
        :class="{ selected: selected && s.key === selected.join('.') }"
        :d="s.outer"
        role="button"
        tabindex="0"
        :aria-label="`Section ${s.key || 1}`"
        :aria-pressed="!!selected && s.key === selected.join('.')"
        @click="emit('select', s.path)"
        @keydown.enter.prevent="emit('select', s.path)"
        @keydown.space.prevent="emit('select', s.path)"
      />
      <rect v-for="b in bars" :key="b.key" class="bar" :class="[b.dir, { moving: moving && barKey(moving.bar) === b.key }]" v-bind="b.rect" @pointerdown="onBarDown($event, b)" @pointermove="onBarMove($event)" @pointerup="onBarMove($event, true)" @pointercancel="onBarMove($event, true)" />
    </template>
    <g v-if="measures">
      <g v-for="(m, i) in measures.x" :key="`x${i}`"><path class="size" :d="`M${m.from} ${h + 9}v6M${m.to} ${h + 9}v6M${m.from} ${h + 12}H${m.to}`" /><text :x="m.mid" :y="h + 25">{{ m.text }}</text></g>
      <text :x="w / 2" :y="h + (measures.x.length ? 41 : 22)">{{ text(width) }}</text>
      <g v-for="(m, i) in measures.y" :key="`y${i}`"><path class="size" :d="`M-12 ${m.from}h6M-12 ${m.to}h6M-9 ${m.from}V${m.to}`" /><text :transform="`translate(-16 ${m.mid}) rotate(-90)`">{{ m.text }}</text></g>
      <text :transform="`translate(${measures.y.length ? -33 : -12} ${h / 2}) rotate(-90)`">{{ text(height) }}</text>
    </g>
  </svg>
</template>
