<script setup lang="ts">
import { computed } from 'vue';
import { CATEGORIES, plainLook } from '../lib/furniture';
import type { FurnitureCategory } from '../types';
import FurniturePicture from './FurniturePicture.vue';

/** The models of a category, as they are without any settings. chosen: null for none of them. */
const props = defineProps<{ category: FurnitureCategory; chosen: string | null }>();
const emit = defineEmits<{ choose: [model: string] }>();
const models = computed(() => CATEGORIES[props.category].models.map((m) => plainLook(props.category, m)));
</script>

<template>
  <div class="gallery" role="group" aria-label="Models">
    <button v-for="look in models" :key="look.model.id" type="button" :aria-pressed="look.model.id === chosen" @click="emit('choose', look.model.id)">
      <FurniturePicture :look="look" :size="[84, 62]" /><span>{{ look.model.label }}</span>
    </button>
  </div>
</template>
