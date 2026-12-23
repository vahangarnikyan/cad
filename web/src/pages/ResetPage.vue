<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import AuthCard from '../components/AuthCard.vue';
import { useAction } from '../composables/useAction';
import { useSession } from '../stores/session';
import AppAlert from '../components/ui/AppAlert.vue';
import TextField from '../components/ui/TextField.vue';

const token = String(useRoute().query.token ?? '');
const session = useSession();
const password = ref('');
const done = ref(false);
const { busy, error, run } = useAction();
async function save() {
  if (!(await run(() => api.reset({ token, password: password.value })))) return;
  // Every device was logged out, this one too.
  session.clear();
  done.value = true;
}
</script>

<template>
  <AuthCard title="Choose a new password">
    <p v-if="done">Your password is changed. All devices were logged out.</p>
    <form v-else class="stack" @submit.prevent="save">
      <TextField v-model="password" label="New password" hint="At least 10 characters." type="password" autocomplete="new-password" minlength="10" maxlength="200" required v-focus />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <button class="btn primary block" :disabled="busy">Save password</button>
    </form>
    <template #below>
      <RouterLink v-if="done" class="link" to="/login">Log in</RouterLink>
      <RouterLink v-else class="link" to="/forgot">Send a new link</RouterLink>
    </template>
  </AuthCard>
</template>
