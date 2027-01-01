<script setup lang="ts">
import { computed } from 'vue';
import type { Look } from '../lib/furniture';
import { outlineOf } from '../lib/furniture/kit/pieces';
import type { Pt } from '../types';
import type { Spot } from '../lib/furniture/place';

/** Furniture on the plan, as seen from above and to scale. scale: meters per plan unit. */
const props = defineProps<{ at: Spot; look: Look; scale: number }>();
/** What is higher goes over what is lower; what is below something is dashed, on top. */
const shapes = computed(() => {
  const { model, values } = props.look;
  const text = (outline: Pt[]) => outline.map(({ x, y }) => `${x},${y}`).join(' ');
  const parts = model.parts(values).filter((p) => p.plan);
  const marks = (model.marks?.(values) ?? []).map((m) => ({ kind: m.plan, points: text(m.outline) }));
  const rank = { body: 0, line: 1, under: 2 };
  return [...parts.sort((a, b) => rank[a.plan!] - rank[b.plan!] || a.rings[a.rings.length - 1].z - b.rings[b.rings.length - 1].z).map((p) => ({ kind: p.plan!, points: text(outlineOf(p)) })), ...marks];
});
</script>

<template>
  <g class="furniture" :transform="`translate(${at.x} ${at.y}) rotate(${at.rot - 90}) scale(${1 / scale})`">
    <polygon v-for="(s, i) in shapes" :key="i" :class="s.kind" :points="s.points" />
  </g>
</template>
