<script setup lang="ts">
import { computed } from 'vue';
import { doorFrame, type PlacedOpening } from '../lib/walls/openings';
import { doorShape } from '../lib/doors';
import { isWide, type AnyType } from '../lib/openingTypes';
import { planOf } from '../lib/windows';

/** scale: meters per plan unit. grab: smallest depth of the clickable area, in plan units. type: of a window or door that has one. */
const props = defineProps<{ at: PlacedOpening; scale: number; grab: number; type?: AnyType }>();
/** Windows have a layout, doors do not. */
const windowType = computed(() => (props.at.opening.type === 'window' && props.type && 'layout' in props.type ? props.type : null));
const doorType = computed(() => (props.at.opening.type === 'door' && props.type && 'opens' in props.type ? props.type : null));

const w = computed(() => props.at.width);
const t = computed(() => props.at.seg.thickness);
const angle = computed(() => (Math.atan2(props.at.seg.b.y - props.at.seg.a.y, props.at.seg.b.x - props.at.seg.a.x) * 180) / Math.PI);
const frame = computed(() => (doorType.value ? Math.min(doorType.value.frame / props.scale, w.value / 6) : doorFrame(props.at.opening, props.scale, w.value)));

/** Each leaf, hung between the frames and open at a right angle, with the arc it swings through. Wide doors get two. */
const leaves = computed(() => {
  const o = props.at.opening;
  if (o.type !== 'door' || doorType.value) return [];
  const side = o.flipSide ? -1 : 1;
  const face = (side * t.value) / 2;
  const leaf = (hinge: 1 | -1, size: number) => {
    const x = hinge * (w.value / 2 - frame.value);
    return `M ${x} ${face} V ${face + side * size} A ${size} ${size} 0 0 ${hinge === side ? 1 : 0} ${x - hinge * size} ${face}`;
  };
  const clear = w.value - 2 * frame.value;
  if (isWide(w.value * props.scale)) return [leaf(-1, clear / 2), leaf(1, clear / 2)];
  return [leaf(o.flipHinge ? 1 : -1, clear)];
});

/**
 * Doors with a type. Everything is a path: solid is what is cut through, line is thin, and hint is dashed: where a leaf goes.
 */
const door = computed(() => {
  const type = doorType.value;
  if (!type) return null;
  const { flipSide, flipHinge } = props.at.opening;
  const side = flipSide ? -1 : 1;
  const way = flipHinge ? -1 : 1;
  const s = props.scale;
  const half = t.value / 2;
  const { leaves, posts, fixed } = doorShape(type, w.value * s, type.height);
  const x = (m: number) => way * (m / s - w.value / 2);
  /** A rectangle: along in meters as in the shape, across in plan units towards the side that it opens to. */
  const rect = (x1: number, x2: number, y1: number, y2: number) => `M ${x(x1)} ${side * y1} H ${x(x2)} V ${side * y2} H ${x(x1)} Z`;
  const thick = Math.min(0.04 / s, t.value / 3);
  const out = { solid: [] as string[], line: [] as string[], hint: [] as string[], swing: [] as string[] };
  // Hung in line with the side that it opens to, or in the middle.
  const swung = leaves.some((l) => l.hinge);
  const plane = swung ? half - thick / 2 : 0;
  for (const p of posts) if (p.y1 === 0 && p.x2 - p.x1 < 0.25 && p.y2 > 1) out.solid.push(rect(p.x1, p.x2, plane - thick, plane + thick));
  for (const { box } of fixed) if (box.y1 < 0.5) out.line.push(rect(box.x1, box.x2, plane - thick / 4, plane + thick / 4));
  if (!leaves.length) for (const y of [-half, half]) out.hint.push(`M ${-w.value / 2} ${y} H ${w.value / 2}`);
  const panels = leaves.filter((l) => l.folds);
  for (const l of leaves) {
    const { x1, x2 } = l.box;
    const size = (x2 - x1) / s;
    if (l.hinge) {
      const hinge = x(l.hinge === 'left' ? x1 : x2);
      const to = way * (l.hinge === 'left' ? 1 : -1);
      out.swing.push(`M ${hinge} ${side * half} v ${side * size} A ${size} ${size} 0 0 ${to === -side ? 1 : 0} ${hinge + to * size} ${side * half}`);
    } else if (type.opens === 'slide') {
      const near = half + 0.02 / s;
      out.solid.push(rect(x1, x2, near, near + thick));
      out.hint.push(rect(x1 - (x2 - x1), x1, near, near + thick));
    } else if (type.opens === 'pocket') {
      out.solid.push(rect(x1, x2, -thick / 2, thick / 2));
      out.hint.push(rect(x1 - (x2 - x1), x1, -thick, thick));
    } else if (type.opens === 'patio') {
      const y = (l.track * thick) / 2;
      out.solid.push(rect(x1, x2, y - thick / 3, y + thick / 3));
    } else if (l.folds) {
      // Half open: every other panel comes back to the wall.
      const own = panels.filter((p) => p.slides === l.slides);
      const i = own.indexOf(l);
      const n = l.slides < 0 ? i : own.length - 1 - i;
      const reach = (x2 - x1) * 0.6;
      const start = l.slides < 0 ? own[0].box.x1 : own[own.length - 1].box.x2;
      const at = (k: number) => x(start - l.slides * k * reach);
      const y = (k: number) => side * (half + (k % 2 ? size * 0.8 : 0));
      out.line.push(`M ${at(n)} ${y(n)} L ${at(n + 1)} ${y(n + 1)}`);
      out.hint.push(`M ${x(x1)} 0 H ${x(x2)}`);
    }
  }
  return { solid: out.solid.join(''), line: out.line.join(''), hint: out.hint.join(''), swing: out.swing };
});

/** Windows: the bars between sections, and how those open: a sash that swings, or an arrow. */
const sashes = computed(() => {
  const type = windowType.value;
  if (!type) return null;
  const side = props.at.opening.flipSide ? -1 : 1;
  // From inside, left is where the wall starts, or where it ends when the inside is on the other side.
  const x = (share: number) => side * (share - 0.5) * w.value;
  const parts = planOf(type.layout);
  const thick = Math.min(type.profile / props.scale, w.value / 8);
  const marks = parts.flatMap(({ from, to, section: { opens, outward } }) => {
    const out = outward ? -side : side;
    const size = (to - from) * w.value;
    if (opens === 'left' || opens === 'turnLeft' || opens === 'right' || opens === 'turnRight') {
      const left = opens === 'left' || opens === 'turnLeft';
      const hinge = x(left ? from : to);
      const way = (left ? 1 : -1) * side;
      const face = (out * t.value) / 2;
      return [`M ${hinge} ${face} v ${out * size} A ${size} ${size} 0 0 ${way === -out ? 1 : 0} ${hinge + way * size} ${face}`];
    }
    if (opens === 'slideLeft' || opens === 'slideRight') {
      const way = (opens === 'slideLeft' ? -1 : 1) * side;
      const [mid, y, head] = [x((from + to) / 2), side * (t.value / 2 + 0.07 / props.scale), Math.min(size / 6, 0.07 / props.scale)];
      const end = mid + (way * size) / 4;
      return [`M ${mid - (way * size) / 4} ${y} H ${end} M ${end - way * head} ${y - head} L ${end} ${y} L ${end - way * head} ${y + head}`];
    }
    return [];
  });
  return { bars: parts.slice(1).map((p) => x(p.from) - thick / 2), thick, marks };
});

/** Roller doors: the box with the rolled-up curtain, on the side of the motor, and the end that the motor is at. */
const roll = computed(() => {
  const o = props.at.opening;
  if (o.type !== 'roller') return null;
  const depth = Math.min(0.3 / props.scale, w.value / 4);
  return { y: o.flipSide ? -t.value / 2 - depth : t.value / 2, depth, motor: o.manual ? null : o.flipHinge ? w.value / 2 - depth : -w.value / 2 };
});
</script>

<template>
  <g class="opening" :class="at.opening.type" :transform="`translate(${at.mid.x} ${at.mid.y}) rotate(${angle})`">
    <rect class="grab" :x="-w / 2" :y="-Math.max(t, grab) / 2" :width="w" :height="Math.max(t, grab)" />
    <rect class="cut" :x="-w / 2" :y="-t / 2" :width="w" :height="t" />
    <line :x1="-w / 2" :y1="-t / 2" :x2="-w / 2" :y2="t / 2" />
    <line :x1="w / 2" :y1="-t / 2" :x2="w / 2" :y2="t / 2" />
    <template v-if="at.opening.type === 'window'">
      <line v-for="k in [-0.5, -0.12, 0.12, 0.5]" :key="k" :x1="-w / 2" :y1="k * t" :x2="w / 2" :y2="k * t" />
      <template v-if="sashes">
        <rect v-for="(x, i) in sashes.bars" :key="`b${i}`" class="bar" :x="x" :y="-t * 0.3" :width="sashes.thick" :height="t * 0.6" />
        <path v-for="(d, i) in sashes.marks" :key="`m${i}`" class="sash" :d="d" />
      </template>
    </template>
    <template v-if="frame">
      <rect class="frame" :x="-w / 2" :y="-t / 2" :width="frame" :height="t" />
      <rect class="frame" :x="w / 2 - frame" :y="-t / 2" :width="frame" :height="t" />
    </template>
    <template v-if="roll">
      <line class="curtain" :x1="-w / 2" y1="0" :x2="w / 2" y2="0" />
      <rect class="roll" :x="-w / 2" :y="roll.y" :width="w" :height="roll.depth" />
      <rect v-if="roll.motor !== null" class="motor" :x="roll.motor" :y="roll.y" :width="roll.depth" :height="roll.depth" />
    </template>
    <path v-for="(d, i) in leaves" :key="i" class="leaf" :d="d" />
    <template v-if="door">
      <path v-if="door.hint" class="hint-line" :d="door.hint" />
      <path v-if="door.solid" class="frame" :d="door.solid" />
      <path v-if="door.line" class="leaf" :d="door.line" />
      <path v-for="(d, i) in door.swing" :key="`s${i}`" class="leaf" :d="d" />
    </template>
  </g>
</template>
