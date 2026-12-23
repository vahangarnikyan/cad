<script setup lang="ts">
import { reactive, ref } from 'vue';
import { api } from '../api';
import AuthCard from '../components/AuthCard.vue';
import { useAction } from '../composables/useAction';
import AppAlert from '../components/ui/AppAlert.vue';
import TextField from '../components/ui/TextField.vue';

const form = reactive({ name: '', email: '', password: '' });
const done = ref(false);
const again = ref(false);
const { busy, error, run } = useAction();
const register = async () => (await run(() => api.register(form))) && (done.value = true);
const resend = async () => (again.value = await run(() => api.register(form)));
</script>

<template>
  <AuthCard v-if="done" title="Check your email">
    <p>We sent a link to <strong>{{ form.email }}</strong>. Open it to confirm your address, then log in.</p>
    <p class="hint">Nothing there after a few minutes? Look in the spam folder.</p>
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <AppAlert v-if="again" tone="success">We sent the link again.</AppAlert>
    <div class="row">
      <button type="button" class="btn" :disabled="busy" @click="resend">Send again</button>
      <button type="button" class="btn quiet" @click="done = again = false">Change address</button>
    </div>
    <template #below><RouterLink class="link" to="/login">Go to login</RouterLink></template>
  </AuthCard>
  <AuthCard v-else title="Create an account">
    <form class="stack" @submit.prevent="register">
      <TextField v-model.trim="form.name" label="Name" autocomplete="name" maxlength="80" required v-focus />
      <TextField v-model.trim="form.email" label="Email" type="email" autocomplete="email" required />
      <TextField v-model="form.password" label="Password" hint="At least 10 characters." type="password" autocomplete="new-password" minlength="10" maxlength="200" required />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <button class="btn primary block" :disabled="busy">Create account</button>
    </form>
    <template #below>Have an account? <RouterLink class="link" to="/login">Log in</RouterLink></template>
  </AuthCard>
</template>
