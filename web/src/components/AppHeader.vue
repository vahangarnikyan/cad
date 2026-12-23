<script setup lang="ts">
import { useRouter } from 'vue-router';
import { useAction } from '../composables/useAction';
import { useSession } from '../stores/session';
import AppAlert from './ui/AppAlert.vue';

defineProps<{ title: string; hint?: string }>();
const session = useSession();
const router = useRouter();
const { busy, error, run } = useAction();
const logout = async () => (await run(session.logout)) && router.push('/login');
</script>

<template>
  <nav class="site-nav" aria-label="Main">
    <RouterLink class="brand" to="/">Area53</RouterLink>
    <RouterLink v-for="[to, name] in [['/', 'Projects'], ['/subscription', 'Subscription'], ['/account', 'Account']]" :key="to" :to="to">{{ name }}</RouterLink>
    <span class="who">{{ session.me?.email }}</span>
    <button type="button" class="btn small" :disabled="busy" @click="logout">Log out</button>
  </nav>
  <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
  <header class="page-head">
    <div>
      <h1>{{ title }}</h1>
      <p v-if="hint" class="muted">{{ hint }}</p>
    </div>
    <div><slot /></div>
  </header>
</template>
