import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { api, keepFresh } from '../api';
import { ApiError } from '../http';
import type { Me } from '../types';

/** Who is logged in. */
export const useSession = defineStore('session', () => {
  const me = ref<Me | null>(null);
  const known = ref(false);
  const plan = computed(() => me.value?.plan ?? null);

  async function load() {
    try {
      me.value = await api.me();
      known.value = true;
    } catch (err) {
      if (!(err instanceof ApiError) || err.status !== 401) throw err;
      clear();
    }
  }
  function clear() {
    me.value = null;
    known.value = true;
  }
  async function login(email: string, password: string) {
    await api.login({ email, password });
    await load();
  }
  async function logout() {
    await api.logout();
    clear();
  }
  keepFresh(() => !!me.value);
  return { me, known, plan, load, clear, login, logout };
});
