<script setup lang="ts">
import { onMounted, ref } from 'vue';
import AppIcon from './AppIcon.vue';

/** Open for as long as it is there: use v-if. long: only the middle scrolls when it does not fit. full: as wide as the window. done: what is in it has been done already, so there is nothing to cancel. */
defineProps<{ title: string; wide?: boolean; long?: boolean; full?: boolean; done?: boolean }>();
defineOptions({ inheritAttrs: false });
const emit = defineEmits<{ close: []; submit: [] }>();
const root = ref<HTMLDialogElement | null>(null);
onMounted(() => root.value!.showModal());
</script>

<template>
  <Teleport to="body">
    <!-- A press beside it lands on the dialog itself. Keys stay in here: the editor behind it listens to them too. -->
    <dialog v-bind="$attrs" ref="root" class="dialog" :class="{ wide, long, full }" :aria-label="title" autofocus @cancel.prevent="emit('close')" @pointerdown.self="emit('close')" @keydown.stop>
      <form @submit.prevent="emit('submit')">
        <header>
          <h2>{{ title }}</h2>
          <button type="button" class="btn icon quiet" aria-label="Close" @click="emit('close')"><AppIcon name="close" :size="18" /></button>
        </header>
        <div class="body"><slot /></div>
        <footer>
          <slot v-if="done" name="action" />
          <button type="button" class="btn" @click="emit('close')">{{ done ? 'Done' : 'Cancel' }}</button>
          <slot v-if="!done" name="action" />
        </footer>
      </form>
    </dialog>
  </Teleport>
</template>
