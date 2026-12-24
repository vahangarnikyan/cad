<script setup lang="ts">
import { useRoute, useRouter } from 'vue-router';
import { useAction } from '@web/composables/useAction';
import { useSession } from './session';
import AppAlert from '@web/components/ui/AppAlert.vue';

const LINKS = [['/', 'Users'], ['/orders', 'Orders'], ['/textures', 'Textures'], ['/admins', 'Admins'], ['/log', 'Log'], ['/settings', 'Settings'], ['/account', 'Account']];
const session = useSession();
const route = useRoute();
const router = useRouter();
const { busy, error, run } = useAction();
const logout = async () => (await run(session.logout)) && router.push('/login');
</script>

<template>
  <RouterView v-if="route.meta.open" />
  <div v-else class="site">
    <nav class="site-nav" aria-label="Main">
      <RouterLink class="brand" to="/">Area53 admin</RouterLink>
      <RouterLink v-for="[to, name] in LINKS" :key="to" :to="to" :aria-current="route.path === to || (to === '/' && route.path.startsWith('/users/')) ? 'page' : undefined">{{ name }}</RouterLink>
      <span class="who">{{ session.me?.email }}</span>
      <button type="button" class="btn small" :disabled="busy" @click="logout">Log out</button>
    </nav>
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <RouterView />
  </div>
</template>
