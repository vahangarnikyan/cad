<script setup lang="ts">
/** The frame of the pages before logging in. */
withDefaults(defineProps<{ title: string; brand?: string }>(), { brand: 'Area53' });
</script>

<template>
  <main class="auth">
    <strong class="brand">{{ brand }}</strong>
    <section class="widget">
      <h1>{{ title }}</h1>
      <slot />
    </section>
    <p class="muted"><slot name="below" /></p>
  </main>
</template>
