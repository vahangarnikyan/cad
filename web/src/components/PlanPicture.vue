<script setup lang="ts">
import { computed } from 'vue';
import { doorTypeOf } from '../lib/doors';
import { buildJoints, wallOutlines } from '../lib/walls/joints';
import { normalizeWalls } from '../lib/walls/model';
import { isLoose, placeOpenings } from '../lib/walls/openings';
import { effectiveScale } from '../lib/wiring';
import type { ProjectSummary } from '../types';
import OpeningSymbol from './OpeningSymbol.vue';

/** A small picture of a floor: only its walls, doors and windows. */
const props = defineProps<{ floor: NonNullable<ProjectSummary['preview']> }>();
const scale = computed(() => effectiveScale(props.floor));
const drawing = computed(() => {
  const walls = normalizeWalls(props.floor.walls);
  const outlines = wallOutlines(buildJoints(walls)).map((o) => o.points);
  const all = outlines.flat();
  if (!all.length) return null;
  const [x, y, x2, y2] = [Math.min(...all.map((p) => p.x)), Math.min(...all.map((p) => p.y)), Math.max(...all.map((p) => p.x)), Math.max(...all.map((p) => p.y))];
  const edge = 0.06 * Math.max(x2 - x, y2 - y);
  return {
    box: [x - edge, y - edge, x2 - x + 2 * edge, y2 - y + 2 * edge].join(' '),
    walls: outlines.map((o) => o.map((p) => `${p.x},${p.y}`).join(' ')),
    openings: placeOpenings(props.floor.openings.filter((o) => !isLoose(o)), walls),
  };
});
</script>

<template>
  <svg v-if="drawing" class="plan" :viewBox="drawing.box" aria-hidden="true">
    <polygon v-for="(points, i) in drawing.walls" :key="i" class="wall" :points="points" />
    <OpeningSymbol v-for="o in drawing.openings" :key="o.opening.id" :at="o" :scale="scale" :grab="0" :type="doorTypeOf(o.opening, floor.doors)" />
  </svg>
  <span v-else>No plan yet</span>
</template>
