<script setup lang="ts">
import { computed } from 'vue';
import { doorFrame, type PlacedOpening } from '../lib/walls/openings';
import { planOf } from '../lib/windows';
import type { WindowType } from '../types';

/** scale: meters per plan unit. grab: smallest depth of the clickable area, in plan units. type: of a window that has one. */
const props = defineProps<{ at: PlacedOpening; scale: number; grab: number; type?: WindowType }>();

const w = computed(() => props.at.width);
const t = computed(() => props.at.seg.thickness);
const angle = computed(() => (Math.atan2(props.at.seg.b.y - props.at.seg.a.y, props.at.seg.b.x - props.at.seg.a.x) * 180) / Math.PI);
const frame = computed(() => doorFrame(props.at.opening, props.scale, w.value));

/** Each leaf, hung between the frames and open at a right angle, with the arc it swings through. Wide doors get two. */
const leaves = computed(() => {
  const o = props.at.opening;
  if (o.type !== 'door') return [];
  const side = o.flipSide ? -1 : 1;
  const face = (side * t.value) / 2;
  const leaf = (hinge: 1 | -1, size: number) => {
    const x = hinge * (w.value / 2 - frame.value);
    return `M ${x} ${face} V ${face + side * size} A ${size} ${size} 0 0 ${hinge === side ? 1 : 0} ${x - hinge * size} ${face}`;
  };
  const clear = w.value - 2 * frame.value;
  if (w.value * props.scale > 1.4) return [leaf(-1, clear / 2), leaf(1, clear / 2)];
  return [leaf(o.flipHinge ? 1 : -1, clear)];
});

/** Windows: the bars between sections, and how those open: a sash that swings, or an arrow. */
const sashes = computed(() => {
  if (props.at.opening.type !== 'window' || !props.type) return null;
  const side = props.at.opening.flipSide ? -1 : 1;
  // From inside, left is where the wall starts, or where it ends when the inside is on the other side.
  const x = (share: number) => side * (share - 0.5) * w.value;
  const parts = planOf(props.type.layout);
  const thick = Math.min(props.type.profile / props.scale, w.value / 8);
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
  </g>
</template>
