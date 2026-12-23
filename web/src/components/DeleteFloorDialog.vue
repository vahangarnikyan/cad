<script setup lang="ts">
import { ref } from 'vue';
import { useEditor } from '../stores/editor';
import type { Floor } from '../types';
import AppAlert from './ui/AppAlert.vue';
import AppDialog from './ui/AppDialog.vue';

const props = defineProps<{ floor: Floor }>();
const emit = defineEmits<{ close: [] }>();
const ed = useEditor();
const busy = ref(false);
const error = ref('');

async function remove() {
  busy.value = true;
  error.value = '';
  try {
    await ed.deleteFloor(props.floor.id);
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppDialog :title="`Delete “${floor.name}”?`" @close="emit('close')" @submit="remove">
    <p>Its walls, wiring and plan image are deleted for good. Undo does not bring them back.</p>
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <template #action><button class="btn danger" :disabled="busy">Delete floor</button></template>
  </AppDialog>
</template>
