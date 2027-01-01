<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { drawPicture } from '../lib/picture';
import { stairPieces, trianglesOf } from '../lib/space/stairs';
import { stairShape } from '../lib/stairs';
import type { Stair } from '../types';

/** A stair as one stands before it, a little higher and to the side. height: from floor to floor, in meters. */
const props = defineProps<{ stair: Omit<Stair, 'id' | 'x' | 'y'>; height: number }>();
const canvas = ref<HTMLCanvasElement>();

/** On the page, and how much finer it is drawn, for smooth edges. */
const [WIDE, HIGH, FINE] = [300, 230, 3];
function draw() {
  const stair = { ...props.stair, x: 0, y: 0, rot: 0 };
  const pieces = stairPieces(stair, stairShape(stair, props.height, 1));
  drawPicture(canvas.value, pieces.map((p) => ({ color: p.color, triangles: trianglesOf(p) })), { x: -1, y: stair.flip ? 1.15 : -1.15, z: 0.8 });
}
onMounted(draw);
watch(() => JSON.stringify([props.stair, props.height]), draw);
</script>

<template>
  <canvas ref="canvas" class="window-picture stair-picture" :width="WIDE * FINE" :height="HIGH * FINE" role="img" aria-label="The stairs as they will look"></canvas>
</template>
