<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { count, day } from '@web/lib/money';
import { api } from '../api';
import Pager from '../components/Pager.vue';
import type { UserRow } from '../types';
import AppAlert from '@web/components/ui/AppAlert.vue';
import AppIcon from '@web/components/ui/AppIcon.vue';
import SelectField from '@web/components/ui/SelectField.vue';
import TextField from '@web/components/ui/TextField.vue';

const STATUS = [
  { value: 'all', label: 'All users' },
  { value: 'active', label: 'Active subscription' },
  { value: 'expired', label: 'Subscription ended' },
  { value: 'never', label: 'Never subscribed' },
  { value: 'unverified', label: 'Email not confirmed' },
  { value: 'blocked', label: 'Blocked' },
];
const router = useRouter();
/** The whole row opens the user. The link in it does that itself, and text can still be selected. */
const open = (e: MouseEvent, id: string) => !(e.target as HTMLElement).closest('a') && !getSelection()?.toString() && router.push(`/users/${id}`);
const search = ref('');
const status = ref('all');
const page = ref(0);
const found = ref<{ users: UserRow[]; total: number; pageSize: number } | null>(null);
const error = ref('');
let asked = 0;
async function load() {
  const mine = ++asked;
  try {
    const result = await api.users({ search: search.value, status: status.value, page: page.value });
    // An earlier question can be answered later.
    if (mine === asked) (found.value = result), (error.value = '');
  } catch (err) {
    if (mine === asked) error.value = (err as Error).message;
  }
}
onMounted(load);
let timer = 0;
watch([search, status], () => {
  clearTimeout(timer);
  timer = window.setTimeout(() => (page.value ? (page.value = 0) : void load()), 250);
});
watch(page, load);
</script>

<template>
  <header class="page-head"><h1>Users</h1></header>
  <div class="filters">
    <TextField v-model.trim="search" label="Search by email or name" type="search"><template #before><AppIcon name="search" :size="16" /></template></TextField>
    <SelectField v-model="status" label="Status" :options="STATUS" />
  </div>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <section v-if="found" class="widget">
      <p class="muted">{{ count(found.total, 'user') }}</p>
      <div v-if="found.users.length" class="table-wrap scroll">
        <table class="table roomy">
          <thead><tr><th>Email</th><th>Name</th><th>Subscription</th><th class="num">Projects</th><th>Registered</th><th>Last active</th></tr></thead>
          <tbody>
            <tr v-for="u in found.users" :key="u.id" class="opens" @click="open($event, u.id)">
              <td class="wrap">
                <RouterLink :to="`/users/${u.id}`">{{ u.email }}</RouterLink>{{ ' ' }}
                <span v-if="u.blocked_at" class="badge danger">Blocked</span>{{ ' ' }}
                <span v-if="!u.email_verified_at" class="badge">Not confirmed</span>
              </td>
              <td class="wrap">{{ u.name }}</td>
              <td>
                <template v-if="u.quantity"><span class="badge success">{{ count(u.quantity, 'project') }}</span> until {{ day(u.ends_at!) }}</template>
                <span v-else class="muted">{{ u.ends_at ? `Ended ${day(u.ends_at)}` : 'None' }}</span>
              </td>
              <td class="num">{{ u.projects }}</td>
              <td>{{ day(u.created_at) }}</td>
              <td>{{ u.last_seen_at ? day(u.last_seen_at) : 'Never' }}</td>
            </tr>
          </tbody>
        </table>
      </div>
      <Pager v-model="page" :total="found.total" :size="found.pageSize" />
    </section>
  </div>
</template>
