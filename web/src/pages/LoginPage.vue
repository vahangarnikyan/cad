<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { api } from '../api';
import AuthCard from '../components/AuthCard.vue';
import { useAction } from '../composables/useAction';
import { ApiError } from '../http';
import { nextPath } from '../router';
import { useSession } from '../stores/session';
import AppAlert from '../components/ui/AppAlert.vue';
import TextField from '../components/ui/TextField.vue';

const session = useSession();
const router = useRouter();
const route = useRoute();
const form = reactive({ email: '', password: '' });
const unverified = ref(false);
const sent = ref(false);
const { busy, error, run } = useAction();

async function login() {
  unverified.value = sent.value = false;
  const ok = await run(() =>
    session.login(form.email, form.password).catch((err) => {
      unverified.value = err instanceof ApiError && err.code === 'UNVERIFIED';
      throw err;
    }),
  );
  if (ok) void router.push(nextPath(route.query.next));
}
const resend = async () => (sent.value = await run(() => api.resend(form)));
</script>

<template>
  <AuthCard title="Log in">
    <form class="stack" @submit.prevent="login">
      <TextField v-model.trim="form.email" label="Email" type="email" autocomplete="email" required v-focus />
      <TextField v-model="form.password" label="Password" type="password" autocomplete="current-password" required />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <AppAlert v-if="sent" tone="success">We sent the link again.</AppAlert>
      <button v-else-if="unverified" class="btn block" type="button" :disabled="busy" @click="resend">Send the link again</button>
      <button class="btn primary block" :disabled="busy">Log in</button>
    </form>
    <p><RouterLink class="link" to="/forgot">Forgot your password?</RouterLink></p>
    <template #below>New here? <RouterLink class="link" to="/register">Create an account</RouterLink></template>
  </AuthCard>
</template>
