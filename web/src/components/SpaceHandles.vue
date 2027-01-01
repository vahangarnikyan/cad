<script setup lang="ts">
import type { Edge } from '../lib/space/openings';

/** Over the 3D view: handles to resize a door or window with, and distances while it moves. In pixels. */
export interface Overlay {
  handles: { edge: Edge; x: number; y: number; cursor: string }[];
  lines: { x1: number; y1: number; x2: number; y2: number; text: string }[];
  size: { x: number; y: number; text: string } | null;
  /** Cuts of the finishes. draft: where the next one would be. */
  cuts?: { id: string; x1: number; y1: number; x2: number; y2: number; chosen?: boolean; draft?: boolean }[];
  /** The points of the cut that is selected. */
  points?: { idx: number; x: number; y: number }[];
  /** What the view turns around, while it does. */
  pivot: { x: number; y: number } | null;
}
defineProps<{ overlay: Overlay }>();
const emit = defineEmits<{ grab: [edge: Edge, e: PointerEvent]; point: [idx: number, e: PointerEvent] }>();
const NAMES: Record<Edge, string> = { a: 'Side', b: 'Side', top: 'Top', bottom: 'Bottom' };
</script>

<template>
  <svg class="space-handles" aria-hidden="true">
    <path v-for="(c, i) in overlay.cuts" :key="`cut ${i}`" class="cut" :class="{ chosen: c.chosen, draft: c.draft }" :d="`M${c.x1} ${c.y1}L${c.x2} ${c.y2}`" />
    <g v-for="(l, i) in overlay.lines" :key="i">
      <path :d="`M${l.x1} ${l.y1}L${l.x2} ${l.y2}`" />
      <text :x="(l.x1 + l.x2) / 2" :y="(l.y1 + l.y2) / 2 - 6">{{ l.text }}</text>
    </g>
    <text v-if="overlay.size" class="size" :x="overlay.size.x" :y="overlay.size.y">{{ overlay.size.text }}</text>
    <g v-if="overlay.pivot" class="pivot" :transform="`translate(${overlay.pivot.x} ${overlay.pivot.y})`"><circle r="9" /><circle r="3" /></g>
    <circle v-for="h in overlay.handles" :key="h.edge" class="handle" :cx="h.x" :cy="h.y" r="6.5" :style="{ cursor: h.cursor }" @pointerdown="emit('grab', h.edge, $event)"><title>{{ NAMES[h.edge] }}: drag to resize</title></circle>
    <circle v-for="p in overlay.points" :key="`point ${p.idx}`" class="handle" :cx="p.x" :cy="p.y" r="6.5" style="cursor: move" @pointerdown="emit('point', p.idx, $event)"><title>Drag to move this point</title></circle>
  </svg>
</template>
