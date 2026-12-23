<script setup lang="ts">
import { ref } from 'vue';
import { api } from '../api';
import AuthCard from '../components/AuthCard.vue';
import { useAction } from '../composables/useAction';
import AppAlert from '../components/ui/AppAlert.vue';
import TextField from '../components/ui/TextField.vue';

const email = ref('');
const done = ref(false);
const { busy, error, run } = useAction();
const send = async () => (done.value = await run(() => api.forgot(email.value)));
</script>

<template>
  <AuthCard title="Reset password">
    <p v-if="done">If there is an account for <strong>{{ email }}</strong>, a link to choose a new password is on its way. It works for 1 hour.</p>
    <form v-else class="stack" @submit.prevent="send">
      <TextField v-model.trim="email" label="Email" type="email" autocomplete="email" required v-focus />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <button class="btn primary block" :disabled="busy">Send link</button>
    </form>
    <template #below><RouterLink class="link" to="/login">Go to login</RouterLink></template>
  </AuthCard>
</template>
