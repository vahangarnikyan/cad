<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue';
import { cubeNeighbors, cubeSides, type Axes, type SideId } from '../lib/view';

/** A small cube that turns along with the building: a click on a side looks from there, and dragging it turns the view. The front is the lower edge of the plan. */
const props = defineProps<{ axes: Axes }>();
const emit = defineEmits<{ look: [side: SideId]; start: []; turn: [x: number, y: number]; stop: [] }>();
const sides = computed(() => cubeSides(props.axes, 23));
const others = computed(() => cubeNeighbors(props.axes));

const svg = ref<SVGSVGElement | null>(null);
/** A press that moves no further than this, in pixels, is a click. */
const STILL = 5;
/** The pointer that is down on the cube, and where it was last. */
let grabbed: { id: number; x: number; y: number } | null = null;
const dragging = ref(false);
/** The click that comes at the end of a drag is not meant for a side. */
let dragged = false;
function onDown(e: PointerEvent) {
  if (grabbed || e.button !== 0) return;
  grabbed = { id: e.pointerId, x: e.clientX, y: e.clientY };
  // The first moves may already be outside of the cube.
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onUp);
}
function onMove(e: PointerEvent) {
  if (grabbed?.id !== e.pointerId) return;
  const [x, y] = [e.clientX - grabbed.x, e.clientY - grabbed.y];
  if (!dragging.value) {
    if (Math.hypot(x, y) <= STILL) return;
    // Not any earlier: clicks would no longer reach the sides.
    svg.value!.setPointerCapture(e.pointerId);
    dragging.value = dragged = true;
    emit('start');
  }
  emit('turn', x, y);
  Object.assign(grabbed, { x: e.clientX, y: e.clientY });
}
function onUp(e: PointerEvent) {
  if (grabbed?.id === e.pointerId) release();
}
function release() {
  grabbed = null;
  window.removeEventListener('pointermove', onMove);
  window.removeEventListener('pointerup', onUp);
  window.removeEventListener('pointercancel', onUp);
  if (!dragging.value) return;
  dragging.value = false;
  setTimeout(() => (dragged = false));
  emit('stop');
}
function onClick(e: MouseEvent) {
  if (dragged) e.stopPropagation();
}
onBeforeUnmount(release);
</script>

<template>
  <svg ref="svg" class="space-cube" :class="{ dragging }" viewBox="-42 -42 84 84" role="group" aria-label="Look from" @pointerdown="onDown" @click.capture="onClick">
    <g v-for="s in sides" :key="s.id" role="button" tabindex="0" :aria-label="s.label" @click="emit('look', s.id)" @keydown.enter="emit('look', s.id)">
      <polygon :points="s.points" />
      <text :transform="s.matrix" aria-hidden="true">{{ s.label }}</text>
    </g>
    <g v-for="s in others" :key="`to ${s.id}`" class="arrow" role="button" tabindex="0" :aria-label="s.label" :transform="`rotate(${s.angle})`" @click="emit('look', s.id)" @keydown.enter="emit('look', s.id)">
      <title>{{ s.label }}</title>
      <polygon points="-8,-30 8,-30 0,-40" />
    </g>
  </svg>
</template>
