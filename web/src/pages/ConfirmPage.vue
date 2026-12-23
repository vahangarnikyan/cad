<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useRoute } from 'vue-router';
import { api } from '../api';
import AuthCard from '../components/AuthCard.vue';
import { useAction } from '../composables/useAction';
import { useSession } from '../stores/session';
import AppAlert from '../components/ui/AppAlert.vue';

/** Opened from an email: the link itself is the confirmation. */
const props = defineProps<{ what: 'registration' | 'change' }>();
const token = String(useRoute().query.token ?? '');
const session = useSession();
const done = ref(false);
const { error, run } = useAction();
onMounted(async () => {
  done.value = await run(() => (props.what === 'change' ? api.confirmEmail(token) : api.verify(token)));
  if (done.value && session.me) await session.load().catch(() => {});
});
</script>

<template>
  <AuthCard title="Confirm email address">
    <p v-if="done">{{ what === 'change' ? 'Your new address is confirmed. Use it to log in from now on.' : 'Your address is confirmed. You can log in now.' }}</p>
    <template v-else-if="error">
      <AppAlert tone="danger">{{ error }}</AppAlert>
      <p class="hint">{{ what === 'change' ? 'Ask for the change again on the Account page.' : 'If you confirmed it before, just log in. Otherwise log in to get a new link.' }}</p>
    </template>
    <p v-else class="muted">Confirming…</p>
    <template #below><RouterLink class="link" :to="session.me ? '/account' : '/login'">{{ session.me ? 'Go to your account' : 'Log in' }}</RouterLink></template>
  </AuthCard>
</template>
