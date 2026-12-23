<script setup lang="ts">
import { reactive } from 'vue';
import { useAction } from '../composables/useAction';
import AppAlert from './ui/AppAlert.vue';
import TextField from './ui/TextField.vue';

const props = defineProps<{ change: (body: { current: string; password: string }) => Promise<unknown> }>();
const emit = defineEmits<{ changed: [] }>();
const form = reactive({ current: '', password: '', done: false });
const { busy, error, run } = useAction();
async function save() {
  form.done = false;
  if (!(await run(() => props.change({ current: form.current, password: form.password })))) return;
  Object.assign(form, { current: '', password: '', done: true });
  emit('changed');
}
</script>

<template>
  <section class="widget">
    <h2>Password</h2>
    <form class="form" @submit.prevent="save">
      <TextField v-model="form.current" label="Current password" type="password" autocomplete="current-password" required />
      <TextField v-model="form.password" label="New password" hint="At least 10 characters." type="password" autocomplete="new-password" minlength="10" maxlength="200" required />
      <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
      <AppAlert v-if="form.done" tone="success">Password changed. Your other devices were logged out.</AppAlert>
      <div><button class="btn" :disabled="busy">Change password</button></div>
    </form>
  </section>
</template>
