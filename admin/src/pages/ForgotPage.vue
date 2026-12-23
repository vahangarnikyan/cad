<script setup lang="ts">
import { ref } from 'vue';
import AuthCard from '@web/components/AuthCard.vue';
import { useAction } from '@web/composables/useAction';
import { api } from '../api';
import AppAlert from '@web/components/ui/AppAlert.vue';
import TextField from '@web/components/ui/TextField.vue';

const email = ref('');
const done = ref(false);
const { busy, error, run } = useAction();
const send = async () => (done.value = await run(() => api.forgot(email.value)));
</script>

<template>
  <AuthCard title="Reset password" brand="Area53 admin">
    <p v-if="done">If <strong>{{ email }}</strong> is an admin, a link to choose a new password is on its way. It works for 1 hour.</p>
    <form v-else class="stack" @submit.prevent="send">
      <TextField v-model.trim="email" label="Email" type="email" autocomplete="email" required v-focus />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <button class="btn primary block" :disabled="busy">Send link</button>
    </form>
    <template #below><RouterLink class="link" to="/login">Go to login</RouterLink></template>
  </AuthCard>
</template>
