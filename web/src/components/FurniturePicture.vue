<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import type { Look } from '../lib/furniture';
import { trianglesIn } from '../lib/furniture/kit/pieces';
import { drawPicture } from '../lib/picture';

/** Furniture as one stands before it, a little higher and to the side. size: on the page. */
const props = withDefaults(defineProps<{ look: Look; size?: [number, number] }>(), { size: () => [300, 190] });
const canvas = ref<HTMLCanvasElement>();
/** How much finer it is drawn, for smooth edges. */
const FINE = 3;
/** What goes up to the ceiling is only shown to begin. */
const BEGIN = 0.35;
const parts = ({ model, values }: Look) => [...model.parts(values), ...(model.rise?.(values, model.size(values).height + (model.begin?.(values) ?? BEGIN)) ?? [])];
const draw = () => drawPicture(canvas.value, parts(props.look).map((p) => ({ color: p.color, opacity: p.opacity, triangles: trianglesIn(p) })), { x: props.look.model.seenFrom?.(props.look.values) === 'right' ? 0.65 : -0.65, y: 1.25, z: 0.85 });
onMounted(draw);
watch(() => JSON.stringify([props.look.model.id, props.look.values]), draw);
</script>

<template>
  <canvas ref="canvas" class="window-picture furniture-picture" :style="{ width: size[0] + 'px', height: 'auto' }" :width="size[0] * FINE" :height="size[1] * FINE" role="img" :aria-label="`${look.model.label}, as it will look`"></canvas>
</template>
