<script setup lang="ts">
import { reactive } from 'vue';
import { useRouter } from 'vue-router';
import AuthCard from '@web/components/AuthCard.vue';
import { useAction } from '@web/composables/useAction';
import { useSession } from '../session';
import AppAlert from '@web/components/ui/AppAlert.vue';
import TextField from '@web/components/ui/TextField.vue';

const session = useSession();
const router = useRouter();
const form = reactive({ email: '', password: '' });
const { busy, error, run } = useAction();
const login = async () => (await run(() => session.login(form.email, form.password))) && router.push('/');
</script>

<template>
  <AuthCard title="Log in" brand="Area53 admin">
    <form class="stack" @submit.prevent="login">
      <TextField v-model.trim="form.email" label="Email" type="email" autocomplete="email" required v-focus />
      <TextField v-model="form.password" label="Password" type="password" autocomplete="current-password" required />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <button class="btn primary block" :disabled="busy">Log in</button>
    </form>
    <p><RouterLink class="link" to="/forgot">Forgot your password?</RouterLink></p>
  </AuthCard>
</template>
