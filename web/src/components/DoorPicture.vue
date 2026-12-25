<script setup lang="ts">
import { computed, useId } from 'vue';
import type { Box } from '../lib/arch';
import { boxPoints, doorShape, leafMarks, swings } from '../lib/doors';
import { lengthText } from '../lib/units';
import { GLASS_COLOR } from '../lib/windows';
import { useEditor } from '../stores/editor';
import type { DoorType, Pt } from '../types';

/**
 * A door from the front, to scale. mirrored: hinged at the right as seen from the side that it opens to. back: seen from the
 * other side. room: pixels that it may take. sizes: with its measures and handles.
 */
const props = withDefaults(defineProps<{ look: Omit<DoorType, 'id' | 'name' | 'width' | 'height' | 'arch'>; width: number; height: number; arch?: number; mirrored?: boolean; back?: boolean; room?: [number, number]; sizes?: boolean }>(), { arch: 0, room: () => [270, 270] });
const ed = useEditor();
const id = useId();
const shape = computed(() => doorShape(props.look, props.width, props.height, props.arch));
const edge = computed(() => (props.look.trim ?? 0) + (props.look.opens === 'slide' ? 0.05 : 0));
const MARGIN = { left: 30, bottom: 44 };
/** Pixels per meter. */
const k = computed(() => {
  const [w, h] = props.sizes ? [props.room[0] - MARGIN.left, props.room[1] - MARGIN.bottom] : props.room;
  return Math.min(w / (props.width + 2 * edge.value), h / (props.height + edge.value));
});
const w = computed(() => props.width * k.value);
const h = computed(() => props.height * k.value);
const out = computed(() => edge.value * k.value);
const turned = computed(() => !!props.mirrored !== !!props.back);
const px = (x: number) => (turned.value ? props.width - x : x) * k.value;
const py = (y: number) => (props.height - y) * k.value;
const line = (points: Pt[]) => 'M' + points.map((p) => `${px(p.x).toFixed(2)},${py(p.y).toFixed(2)}`).join('L');
const area = (points: Pt[]) => line(points) + 'Z';
const boxPath = (b: Box) => area(boxPoints(b));
const leafColor = computed(() => (props.back ? props.look.outside : props.look.inside));
const frameColor = computed(() => (props.back ? props.look.frameOutside : props.look.frameInside));
const glass = computed(() => GLASS_COLOR[props.look.glass].color);
const shiny = computed(() => props.look.glass !== 'frosted');
const leaves = computed(() => {
  const list = shape.value.leaves.map((l, i) => ({ ...l, key: i, d: area(l.outline), marks: leafMarks(l).map(line).join('') }));
  // The one in front is drawn last.
  return list.sort((a, b) => (props.back ? b.track - a.track : a.track - b.track));
});
/** Dark leaves get light lines. */
const dark = computed(() => {
  const n = parseInt(leafColor.value.slice(1), 16);
  return props.look.material !== 'glass' && !['glass', 'bars'].includes(props.look.style) && ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11 < 110;
});
const away = computed(() => props.back && swings(props.look.opens));
/** Seen from the back, a leaf in front of the wall is only seen through the opening. */
const hidden = computed(() => props.back && props.look.opens === 'slide');
const text = (m: number) => lengthText(m, ed.prefs.units);
/** Fixed panels and leaves along the floor. */
const cuts = computed(() => {
  const { zone, fixed } = shape.value;
  const sides = fixed.filter((f) => f.box.y1 < 0.5).map((f) => f.box);
  if (!sides.length) return [];
  return [zone, ...sides].map(({ x1, x2 }) => ({ from: px(x1), to: px(x2), mid: px((x1 + x2) / 2), text: (x2 - x1) * k.value > 20 ? text(x2 - x1).replace(/ .*/, '') : '' }));
});
</script>

<template>
  <svg
    class="window-picture"
    :viewBox="sizes ? `${-MARGIN.left - out} ${-out - 2} ${w + 2 * out + MARGIN.left + 6} ${h + out + MARGIN.bottom + 2}` : `${-out - 1} ${-out - 1} ${w + 2 * out + 2} ${h + out + 2}`"
    :width="sizes ? w + 2 * out + MARGIN.left + 6 : w + 2 * out + 2"
    :height="sizes ? h + out + MARGIN.bottom + 2 : h + out + 2"
    role="img"
    :aria-label="`Door from ${back ? 'the other side' : 'the side it opens to'}, ${text(width)} × ${text(height)}`"
  >
    <defs>
      <linearGradient :id="id" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".5" /><stop offset=".45" stop-color="#fff" stop-opacity=".08" /><stop offset="1" stop-color="#fff" stop-opacity=".22" /></linearGradient>
      <clipPath :id="id + 'c'"><path :d="area(shape.outline)" /></clipPath>
    </defs>
    <path :d="area(shape.outline)" fill="#1b2123" />
    <path v-if="shape.trim" class="line-edge" :d="area(shape.trim)" :fill="frameColor" />
    <path v-if="shape.frame" class="line-edge" :d="area(shape.frame)" :fill="frameColor" />
    <g v-for="(f, i) in shape.fixed" :key="`f${i}`"><path class="line-edge" :d="area(f.outline)" :fill="glass" /><path v-if="shiny" :d="area(f.outline)" :fill="`url(#${id})`" /></g>
    <path v-for="(p, i) in shape.posts" :key="`p${i}`" class="line-edge" :d="boxPath(p)" :fill="frameColor" />
    <g :clip-path="hidden ? `url(#${id}c)` : undefined">
      <g v-for="l in leaves" :key="l.key">
        <path class="line-edge" :d="l.d" :fill="l.allGlass ? glass : leafColor" />
        <template v-for="(p, i) in l.panes" :key="i">
          <path class="line-edge" :d="area(p.outline)" :fill="p.glass ? glass : leafColor" />
          <path v-if="!p.glass || shiny" :d="area(p.outline)" :fill="p.glass ? `url(#${id})` : 'rgb(0 0 0 / .07)'" />
        </template>
        <path v-for="(b, i) in l.bars" :key="`b${i}`" :d="area(b)" :fill="leafColor" />
        <path v-if="l.marks" class="marks" :class="{ away, light: dark }" :d="l.marks" />
        <path v-if="l.handle && sizes" class="line-edge" :d="boxPath(l.handle)" fill="#8f989c" />
      </g>
    </g>
    <path v-if="shape.threshold" class="line-edge" :d="boxPath(shape.threshold)" fill="#8f989c" />
    <g v-if="sizes">
      <g v-for="(c, i) in cuts" :key="i"><path class="size" :d="`M${c.from} ${h + 7}v6M${c.to} ${h + 7}v6M${c.from} ${h + 10}H${c.to}`" /><text :x="c.mid" :y="h + 23">{{ c.text }}</text></g>
      <text :x="w / 2" :y="h + (cuts.length ? 39 : 20)">{{ text(width) }}</text>
      <text :transform="`translate(${-out - 10} ${h / 2}) rotate(-90)`">{{ text(height) }}</text>
    </g>
  </svg>
</template>
