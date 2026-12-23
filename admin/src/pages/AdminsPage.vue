<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAction } from '@web/composables/useAction';
import { day } from '@web/lib/money';
import { api } from '../api';
import { useSession } from '../session';
import type { Admin } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';
import AppDialog from '@web/components/ui/AppDialog.vue';

const session = useSession();
const admins = ref<Admin[] | null>(null);
const removing = ref<Admin | null>(null);
const { busy, error, run } = useAction();
onMounted(() => run(async () => (admins.value = await api.admins())));
async function remove() {
  const { id } = removing.value!;
  removing.value = null;
  await run(async () => (await api.removeAdmin(id), (admins.value = await api.admins())));
}
</script>

<template>
  <header class="page-head"><h1>Admins</h1></header>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <section v-if="admins" class="widget">
      <div class="table-wrap scroll">
        <table class="table roomy">
          <thead><tr><th>Email</th><th>Added</th><th>Last active</th><th></th></tr></thead>
          <tbody>
            <tr v-for="a in admins" :key="a.id">
              <td class="wrap">{{ a.email }}</td>
              <td>{{ day(a.created_at) }}</td>
              <td>{{ a.last_seen_at ? day(a.last_seen_at) : 'Never' }}</td>
              <td class="end"><span v-if="a.id === session.me?.id" class="badge success">You</span><button v-else type="button" class="btn small quiet danger" :disabled="busy" @click="removing = a">Remove</button></td>
            </tr>
          </tbody>
        </table>
      </div>
      <p class="hint">New admins are added on the server, with <code>npm run create-admin -- name@example.com</code>.</p>
    </section>
  </div>
  <AppDialog v-if="removing" title="Remove this admin?" @close="removing = null" @submit="remove">
    <p>{{ removing.email }} is logged out of the admin app at once and cannot log in again. An editor account with the same address stays as it is.</p>
    <template #action><button class="btn danger">Remove</button></template>
  </AppDialog>
</template>
