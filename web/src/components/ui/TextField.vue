<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';

/**
 * A field with its label on the border. Use v-model (also .trim and .number), or :value with @change.
 * Anything else, such as maxlength, goes to the input. raised: the label stays up, so that the placeholder shows.
 */
defineOptions({ inheritAttrs: false });
const props = withDefaults(
  defineProps<{ label: string; modelValue?: string | number; modelModifiers?: { trim?: true; number?: true }; type?: string; unit?: string; hint?: string; placeholder?: string; raised?: boolean; tone?: 'danger' | 'warning'; title?: string }>(),
  { type: 'text', placeholder: ' ', modelModifiers: () => ({}) },
);
const emit = defineEmits<{ 'update:modelValue': [value: string | number] }>();

const input = ref<HTMLInputElement | null>(null);
function valueOf(text: string) {
  const t = props.modelModifiers.trim ? text.trim() : text;
  return props.modelModifiers.number && t !== '' && !Number.isNaN(Number(t)) ? Number(t) : t;
}
// Not while the text already means the same: a space at the end would disappear while typing.
const sync = () => {
  if (props.modelValue !== undefined && input.value && valueOf(input.value.value) !== props.modelValue) input.value.value = String(props.modelValue);
};
onMounted(sync);
watch(() => props.modelValue, sync, { flush: 'post' });

const shown = ref(false);
const kind = computed(() => (props.type === 'password' && shown.value ? 'text' : props.type));
defineExpose({ focus: () => input.value?.focus() });
</script>

<template>
  <label class="field" :class="[tone, { raised }]" :title="title">
    <span class="label">{{ label }}</span>
    <span class="input">
      <slot name="before" />
      <input ref="input" v-bind="$attrs" :type="kind" :placeholder="placeholder" :aria-invalid="tone === 'danger' || undefined" @input="modelValue !== undefined && emit('update:modelValue', valueOf(($event.target as HTMLInputElement).value))" />
      <span v-if="unit" class="unit">{{ unit }}</span>
      <button v-if="type === 'password'" type="button" class="in-button" aria-label="Show password" :aria-pressed="shown" @click="shown = !shown"><AppIcon name="eye" :size="16" /></button>
    </span>
    <span v-if="hint" class="hint">{{ hint }}</span>
  </label>
</template>
