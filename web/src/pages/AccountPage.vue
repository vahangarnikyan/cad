<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { api } from '../api';
import AppHeader from '../components/AppHeader.vue';
import DevicesSection from '../components/DevicesSection.vue';
import PasswordSection from '../components/PasswordSection.vue';
import { useAction } from '../composables/useAction';
import { useSession } from '../stores/session';
import AppAlert from '../components/ui/AppAlert.vue';
import AppDialog from '../components/ui/AppDialog.vue';
import TextField from '../components/ui/TextField.vue';

const session = useSession();
const router = useRouter();

const name = ref(session.me?.name ?? '');
const profile = useAction();
const saved = ref('');
async function rename() {
  saved.value = '';
  if (await profile.run(async () => (await api.rename(name.value), await session.load()))) saved.value = 'Saved.';
}

const mail = reactive({ email: '', password: '', sentTo: '' });
const mailing = useAction();
async function changeEmail() {
  mail.sentTo = '';
  if (await mailing.run(() => api.changeEmail({ email: mail.email, password: mail.password }))) Object.assign(mail, { sentTo: mail.email, email: '', password: '' });
}

const devices = ref<InstanceType<typeof DevicesSection> | null>(null);

const removing = ref(false);
const removePassword = ref('');
const removal = useAction();
async function removeAccount() {
  if (!(await removal.run(() => api.deleteAccount(removePassword.value)))) return;
  session.clear();
  void router.push('/login');
}
</script>

<template>
  <div class="site">
    <AppHeader title="Account" />
    <div class="sheets">
      <section class="widget">
        <h2>Profile</h2>
        <form class="form" @submit.prevent="rename">
          <TextField v-model.trim="name" label="Name" autocomplete="name" maxlength="80" required />
          <AppAlert v-if="profile.error.value" tone="danger">{{ profile.error.value }}</AppAlert>
          <div class="row"><button class="btn primary" :disabled="profile.busy.value">Save</button><span class="muted" role="status">{{ saved }}</span></div>
        </form>
      </section>

      <section class="widget">
        <h2>Email address</h2>
        <p>{{ session.me?.email }}</p>
        <form class="form" @submit.prevent="changeEmail">
          <TextField v-model.trim="mail.email" label="New address" type="email" autocomplete="email" required />
          <TextField v-model="mail.password" label="Your password" type="password" autocomplete="current-password" required />
          <AppAlert v-if="mailing.error.value" tone="danger">{{ mailing.error.value }}</AppAlert>
          <AppAlert v-if="mail.sentTo">Open the link we sent to {{ mail.sentTo }} to finish the change.</AppAlert>
          <div><button class="btn" :disabled="mailing.busy.value">Change address</button></div>
        </form>
      </section>

      <PasswordSection :change="api.changePassword" @changed="devices?.refresh()" />
      <DevicesSection ref="devices" :load="api.devices" :end="api.endDevice" :end-others="api.endOtherDevices" />

      <section class="widget">
        <h2>Delete account</h2>
        <p class="muted">Deletes your projects, plans and subscription for good.</p>
        <div><button type="button" class="btn danger" @click="removing = true">Delete account</button></div>
      </section>
    </div>

    <AppDialog v-if="removing" title="Delete your account?" @close="removing = false" @submit="removeAccount">
      <p>All your projects, plans and wiring are deleted, and what is left of your subscription is lost. This cannot be undone. Records of payments are kept.</p>
      <TextField v-model="removePassword" label="Your password" type="password" autocomplete="current-password" required v-focus />
      <AppAlert v-if="removal.error.value" tone="danger">{{ removal.error.value }}</AppAlert>
      <template #action><button class="btn danger" :disabled="removal.busy.value">Delete account</button></template>
    </AppDialog>
  </div>
</template>
