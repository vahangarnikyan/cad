<script setup lang="ts">
/** A message in one of the four colours. title: puts the text under it. action: a button beside it. */
withDefaults(defineProps<{ tone?: 'success' | 'info' | 'warning' | 'danger'; title?: string; closable?: boolean }>(), { tone: 'info' });
const emit = defineEmits<{ close: [] }>();
</script>

<template>
  <div class="alert" :class="[tone, { line: !title }]" :role="tone === 'danger' ? 'alert' : 'status'">
    <svg viewBox="0 0 20 20" aria-hidden="true">
      <template v-if="tone === 'warning'">
        <path fill="currentColor" stroke="currentColor" stroke-width="3" stroke-linejoin="round" d="M10 3.2 17.6 16.4H2.4z" />
        <path class="mark" d="M10 7.6v3.8M10 14.6v.01" />
      </template>
      <template v-else>
        <circle cx="10" cy="10" r="10" fill="currentColor" />
        <path class="mark" :d="{ success: 'M5.8 10.4l2.9 2.9 5.5-6.3', info: 'M10 9.4v4.8M10 5.9v.01', danger: 'M6.8 6.8l6.4 6.4M13.2 6.8l-6.4 6.4' }[tone]" />
      </template>
    </svg>
    <strong v-if="title">{{ title }}</strong>
    <p><slot /></p>
    <slot name="action" />
    <button v-if="closable" type="button" class="close" aria-label="Close" @click="emit('close')">
      <svg width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M2 2l8 8M10 2l-8 8" /></svg>
    </button>
  </div>
</template>
