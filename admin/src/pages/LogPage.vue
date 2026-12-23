<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAction } from '@web/composables/useAction';
import { api } from '../api';
import LogTable from '../components/LogTable.vue';
import type { LogEntry } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';

const entries = ref<LogEntry[] | null>(null);
const { error, run } = useAction();
onMounted(() => run(async () => (entries.value = await api.log())));
</script>

<template>
  <header class="page-head"><h1>Log</h1></header>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <section v-if="entries" class="widget">
      <p v-if="!entries.length" class="muted">Nothing yet.</p>
      <LogTable v-else :entries="entries" users />
    </section>
  </div>
</template>
