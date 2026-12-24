<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { useAction } from '../composables/useAction';
import { useEditor } from '../stores/editor';
import type { Texture } from '../types';
import AppAlert from './ui/AppAlert.vue';
import AppDialog from './ui/AppDialog.vue';
import TextureLibrary from './ui/TextureLibrary.vue';

/** The library of the user, and the shared one: to choose a texture for a wall or a floor from. */
const props = defineProps<{ current?: string }>();
const emit = defineEmits<{ close: []; use: [texture: Texture] }>();
const ed = useEditor();
const chosen = ref<string | null>(props.current ?? null);
const { error, run } = useAction();
onMounted(() => run(ed.loadLibrary));
const picked = () => ed.library?.find((t) => t.id === chosen.value);
function use() {
  const texture = picked();
  if (texture) emit('use', texture);
}
</script>

<template>
  <AppDialog title="Textures" wide long @close="emit('close')" @submit="use">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <TextureLibrary v-model="chosen" :textures="ed.library" :src="(t) => `/uploads/${t.file}`" :unit="ed.prefs.units" :own="(t) => !t.shared" :upload="ed.uploadTexture" :change="ed.changeTexture" :remove="ed.removeTexture" />
    <template #action><button class="btn primary" :disabled="!picked()">Use this texture</button></template>
  </AppDialog>
</template>
