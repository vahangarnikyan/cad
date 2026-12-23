<script setup lang="ts">
import { ref } from 'vue';
import { useRoute } from 'vue-router';
import AuthCard from '@web/components/AuthCard.vue';
import { useAction } from '@web/composables/useAction';
import { api } from '../api';
import { useSession } from '../session';
import AppAlert from '@web/components/ui/AppAlert.vue';
import TextField from '@web/components/ui/TextField.vue';

const token = String(useRoute().query.token ?? '');
const session = useSession();
const password = ref('');
const done = ref(false);
const { busy, error, run } = useAction();
async function save() {
  if (!(await run(() => api.reset({ token, password: password.value })))) return;
  session.clear();
  done.value = true;
}
</script>

<template>
  <AuthCard title="Choose a password" brand="Area53 admin">
    <p v-if="done">Your password is set. It is only for the admin app.</p>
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
