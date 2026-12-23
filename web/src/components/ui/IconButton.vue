<script setup lang="ts">
import AppIcon from './AppIcon.vue';
import type { IconName } from './icons';

/** A button with only an icon. Its name, and the key that does the same, show beside it. */
withDefaults(defineProps<{ icon: IconName; label: string; keys?: string; tip?: string; size?: number }>(), { tip: 'below', size: 20 });
</script>

<template>
  <button type="button" class="btn icon" :aria-label="label">
    <AppIcon :name="icon" :size="size" />
    <span class="tip" :class="tip" aria-hidden="true">{{ label }}<kbd v-if="keys">{{ keys }}</kbd></span>
  </button>
</template>
