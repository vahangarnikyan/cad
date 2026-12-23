<script setup lang="ts">
import { ref } from 'vue';
import DevicesSection from '@web/components/DevicesSection.vue';
import PasswordSection from '@web/components/PasswordSection.vue';
import { api } from '../api';
import { useSession } from '../session';

const session = useSession();
const devices = ref<InstanceType<typeof DevicesSection> | null>(null);
</script>

<template>
  <header class="page-head">
    <div>
      <h1>Account</h1>
      <p class="muted">{{ session.me?.email }}. This account is only for the admin app. An account in the editor with the same address is separate, with its own password.</p>
    </div>
  </header>
  <div class="sheets">
    <PasswordSection :change="api.changePassword" @changed="devices?.refresh()" />
    <DevicesSection ref="devices" :load="api.devices" :end="api.endDevice" :end-others="api.endOtherDevices" />
  </div>
</template>
