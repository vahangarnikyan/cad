<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAction } from '@web/composables/useAction';
import type { Texture } from '@web/types';
import { api } from '../api';
import AppAlert from '@web/components/ui/AppAlert.vue';
import TextureLibrary from '@web/components/ui/TextureLibrary.vue';

const textures = ref<Texture[] | null>(null);
const chosen = ref<string | null>(null);
const { error, run } = useAction();
const load = async () => void (textures.value = await api.textures());
onMounted(() => run(load));
async function upload(file: File) {
  const added = await api.addTexture(file);
  await load();
  return added;
}
const change = async (id: string, patch: Partial<Pick<Texture, 'name' | 'tile_width'>>) => (await api.changeTexture(id, patch), load());
const remove = async (id: string) => (await api.removeTexture(id), load());
</script>

<template>
  <header class="page-head"><h1>Textures</h1></header>
  <div class="sheets">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <section class="widget">
      <p class="hint">Every user can put these on walls. What users upload themselves is only for them, and is not shown here.</p>
      <TextureLibrary v-model="chosen" :textures="textures" :src="(t) => `/api/admin/assets/${t.id}/file`" unit="mm" :own="() => true" :upload="upload" :change="change" :remove="remove" />
    </section>
  </div>
</template>
