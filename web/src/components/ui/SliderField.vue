<script setup lang="ts">
/** text: what to show instead of the number and its unit. */
defineProps<{ label: string; modelValue: number; min: number; max: number; step?: number; unit?: string; text?: string; hint?: string; disabled?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: number] }>();
</script>

<template>
  <label class="slider">
    <span>{{ label }}</span>
    <output>{{ text ?? `${modelValue} ${unit ?? ''}` }}</output>
    <input type="range" :min="min" :max="max" :step="step ?? 1" :value="modelValue" :disabled="disabled" :style="{ '--at': `${((modelValue - min) / (max - min)) * 100}%` }" @input="emit('update:modelValue', Number(($event.target as HTMLInputElement).value))" />
    <span v-if="hint" class="hint">{{ hint }}</span>
  </label>
</template>
