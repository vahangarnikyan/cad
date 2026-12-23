import { defineStore } from 'pinia';
import { ref } from 'vue';
import { ApiError } from '@web/http';
import { api } from './api';
import type { Me } from './types';

export const useSession = defineStore('session', () => {
  const me = ref<Me | null>(null);
  const known = ref(false);
  function clear() {
    me.value = null;
    known.value = true;
  }
  async function load() {
    try {
      me.value = await api.me();
      known.value = true;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      clear();
    }
  }
  async function login(email: string, password: string) {
    await api.login({ email, password });
    await load();
  }
  async function logout() {
    await api.logout();
    clear();
  }
  return { me, known, clear, load, login, logout };
});
