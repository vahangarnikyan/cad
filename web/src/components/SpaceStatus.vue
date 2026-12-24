<script setup lang="ts">
import AppAlert from './ui/AppAlert.vue';

/** What stands in for the 3D view while its code loads, or when that failed. */
defineProps<{ error?: Error }>();
</script>

<template>
  <main class="drawing" aria-label="3D view">
    <div class="message">
      <AppAlert v-if="error" tone="danger">The 3D view could not be loaded. Check your connection and reload the page.</AppAlert>
      <p v-else class="muted" role="status">Loading 3D…</p>
    </div>
  </main>
</template>
