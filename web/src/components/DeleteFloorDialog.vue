<script setup lang="ts">
import { ref } from 'vue';
import { useEditor } from '../stores/editor';
import type { Floor } from '../types';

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
  <Teleport to="body">
    <div class="overlay" @pointerdown.self="emit('close')" @keydown.esc="emit('close')">
      <div class="dialog narrow">
        <h2>Delete “{{ floor.name }}”?</h2>
        <p class="muted">Its walls, wiring and plan image are deleted for good. Undo does not bring them back.</p>
        <p v-if="error" class="callout error">{{ error }}</p>
        <div class="dialog-actions">
          <button class="btn" v-focus @click="emit('close')">Cancel</button>
          <button class="btn danger" :disabled="busy" @click="remove">Delete floor</button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
