<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAction } from '../composables/useAction';
import type { Device } from '../types';
import AppAlert from './ui/AppAlert.vue';

const props = defineProps<{ load: () => Promise<Device[]>; end: (id: string) => Promise<unknown>; endOthers: () => Promise<unknown> }>();
const devices = ref<Device[]>([]);
const { busy, error, run } = useAction();
const refresh = () => run(async () => (devices.value = await props.load()));
const after = (job: () => Promise<unknown>) => run(async () => (await job(), (devices.value = await props.load())));
onMounted(refresh);
defineExpose({ refresh });
</script>

<template>
  <section class="widget">
    <h2>Devices</h2>
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <div class="table-wrap scroll">
      <table class="table roomy">
        <thead><tr><th>Device</th><th>Last active</th><th>IP address</th><th></th></tr></thead>
        <tbody>
          <tr v-for="d in devices" :key="d.id">
            <td>{{ d.device }}</td>
            <td><span v-if="d.current" class="badge success">This device</span><template v-else>{{ new Date(d.last_seen_at).toLocaleString() }}</template></td>
            <td>{{ d.ip }}</td>
            <td class="end"><button v-if="!d.current" type="button" class="btn small" :disabled="busy" @click="after(() => end(d.id))">Log out</button></td>
          </tr>
        </tbody>
      </table>
    </div>
    <div v-if="devices.length > 1"><button type="button" class="btn" :disabled="busy" @click="after(endOthers)">Log out all others</button></div>
  </section>
</template>
