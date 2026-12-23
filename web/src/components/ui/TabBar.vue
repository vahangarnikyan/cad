<script setup lang="ts" generic="T extends string | null">
import { nextTick, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';

/** cards: for things that are opened and closed. The slot is for a button after the tabs. */
const props = defineProps<{ label: string; tabs: { value: T; label: string; badge?: number; badgeTitle?: string; closable?: boolean }[]; modelValue: T; cards?: boolean }>();
const emit = defineEmits<{ 'update:modelValue': [value: T]; close: [value: T] }>();
const root = ref<HTMLElement | null>(null);
const all = () => [...(root.value?.querySelectorAll<HTMLElement>('[role=tab]') ?? [])];
const inSight = () => all()[props.tabs.findIndex((t) => t.value === props.modelValue)]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
watch(() => [props.modelValue, props.tabs.length], inSight, { flush: 'post' });

async function onKey(e: KeyboardEvent, i: number) {
  const n = props.tabs.length;
  const to = { ArrowRight: (i + 1) % n, ArrowLeft: (i + n - 1) % n, Home: 0, End: n - 1 }[e.key];
  if (to !== undefined) {
    emit('update:modelValue', props.tabs[to].value);
    await nextTick();
    all()[to]?.focus();
  } else if (e.key === 'Delete' && props.tabs[i].closable) emit('close', props.tabs[i].value);
}
const keys = ['ArrowRight', 'ArrowLeft', 'Home', 'End', 'Delete'];
function onWheel(e: WheelEvent) {
  const el = root.value!;
  if (el.scrollWidth <= el.clientWidth || e.deltaX) return;
  e.preventDefault();
  el.scrollLeft += e.deltaY;
}
</script>

<template>
  <div ref="root" class="tabs" :class="{ cards }" role="tablist" :aria-label="label" @wheel="onWheel">
    <component :is="cards ? 'span' : 'div'" v-for="(t, i) in tabs" :key="String(t.value)" :class="{ plain: !cards }" @mousedown.middle.prevent @auxclick.middle="t.closable && emit('close', t.value)">
      <button type="button" class="tab" role="tab" :aria-selected="t.value === modelValue" :tabindex="t.value === modelValue ? 0 : -1" :title="cards ? t.label : undefined" @click="emit('update:modelValue', t.value)" @keydown="keys.includes($event.key) && ($event.key !== 'Delete' || t.closable) && ($event.preventDefault(), $event.stopPropagation(), onKey($event, i))">
        <span>{{ t.label }}</span><b v-if="t.badge" class="badge warning" :title="t.badgeTitle">{{ t.badge }}</b>
      </button>
      <button v-if="t.closable" type="button" class="close" title="Close" :aria-label="`Close ${t.label}`" @click="emit('close', t.value)"><AppIcon name="close" :size="14" /></button>
    </component>
    <slot />
  </div>
</template>
