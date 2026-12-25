<script setup lang="ts">
import { computed } from 'vue';
import { cubeNeighbors, cubeSides, type Axes, type SideId } from '../lib/view';

/** A small cube that turns along with the building: a click on a side looks from there. The front is the lower edge of the plan. */
const props = defineProps<{ axes: Axes }>();
const emit = defineEmits<{ look: [side: SideId] }>();
const sides = computed(() => cubeSides(props.axes, 23));
const others = computed(() => cubeNeighbors(props.axes));
</script>

<template>
  <svg class="space-cube" viewBox="-42 -42 84 84" role="group" aria-label="Look from">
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
