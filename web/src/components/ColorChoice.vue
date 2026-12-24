<script setup lang="ts">
import { useEditor } from '../stores/editor';

/** Any color, or one that is in this project already. */
defineProps<{ color: string }>();
const emit = defineEmits<{ choose: [color: string] }>();
const ed = useEditor();
</script>

<template>
  <label class="colour"><input type="color" :value="color" @change="(e) => emit('choose', (e.target as HTMLInputElement).value)" />{{ color }}</label>
  <div v-if="ed.colors.length > 1 && !ed.readOnly" class="swatches" role="group" aria-label="Colors in this project">
    <button v-for="c in ed.colors" :key="c" type="button" :style="{ background: c }" :aria-label="c" :aria-pressed="c === color" @click="emit('choose', c)"></button>
  </div>
</template>
