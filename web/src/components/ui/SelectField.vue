<script setup lang="ts" generic="T extends string | number | null">
import { computed, nextTick, onBeforeUnmount, ref, useId } from 'vue';
import AppIcon from './AppIcon.vue';
import { moveBy, startingWith, type Option } from './listbox';

/** A dropdown that shows what modelValue is, also when a change is refused. empty: shown when it is none of the options. */
const props = defineProps<{ label: string; options: Option<T>[]; modelValue: T; empty?: string; hint?: string; disabled?: boolean; title?: string }>();
const emit = defineEmits<{ 'update:modelValue': [value: T] }>();

const id = useId();
const button = ref<HTMLButtonElement | null>(null);
const menu = ref<HTMLElement | null>(null);
const open = ref(false);
const at = ref(-1);
const place = ref<Record<string, string>>({});
const chosen = computed(() => props.options.findIndex((o) => o.value === props.modelValue));

// The list lies over everything, so that a panel or dialog around it does not cut it off.
async function show() {
  if (open.value || props.disabled) return;
  open.value = true;
  at.value = chosen.value >= 0 ? chosen.value : moveBy(props.options, -1, 1);
  await nextTick();
  if (!menu.value || !button.value) return;
  menu.value.showPopover();
  const r = button.value.getBoundingClientRect();
  const height = menu.value.offsetHeight;
  const up = r.bottom + height + 12 > innerHeight && r.top > innerHeight - r.bottom;
  const room = (up ? r.top : innerHeight - r.bottom) - 14;
  place.value = {
    left: `${r.left}px`,
    minWidth: `${r.width}px`,
    maxWidth: `${Math.max(r.width, innerWidth - r.left - 8)}px`,
    maxHeight: `${Math.min(262, room)}px`,
    top: up ? `${r.top - 6 - Math.min(height, room)}px` : `${r.bottom + 6}px`,
  };
  addEventListener('scroll', onScroll, true);
  addEventListener('resize', hide);
  await nextTick();
  bring();
}
function hide() {
  open.value = false;
  removeEventListener('scroll', onScroll, true);
  removeEventListener('resize', hide);
}
const onScroll = (e: Event) => e.target !== menu.value && hide();
onBeforeUnmount(hide);

const bring = () => menu.value?.children[at.value]?.scrollIntoView({ block: 'nearest' });
function go(to: number) {
  at.value = to;
  void nextTick(bring);
}
function pick(i: number) {
  const o = props.options[i];
  if (!o || o.disabled) return;
  hide();
  if (i !== chosen.value) emit('update:modelValue', o.value);
}

let typed = '';
let timer = 0;
function onKey(e: KeyboardEvent) {
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const move = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[e.key];
  if (move !== undefined) {
    if (open.value) go(moveBy(props.options, at.value, move));
    else if (Number.isFinite(move)) void show();
    else return;
  } else if (e.key === 'Escape' && open.value) hide();
  else if ((e.key === 'Enter' || (e.key === ' ' && !typed)) && open.value) pick(at.value);
  else if (e.key.length === 1 && (e.key !== ' ' || typed)) {
    typed += e.key;
    clearTimeout(timer);
    timer = window.setTimeout(() => (typed = ''), 600);
    const i = startingWith(props.options, typed);
    if (i >= 0) {
      if (open.value) go(i);
      else void show().then(() => go(i));
    }
  } else return;
  e.preventDefault();
  e.stopPropagation();
}
</script>

<template>
  <div class="field" :title="title">
    <span :id="id + 'l'" class="label">{{ label }}</span>
    <div class="dropdown">
      <button
        ref="button"
        type="button"
        class="dropdown-button"
        :class="{ empty: chosen < 0 && !empty }"
        role="combobox"
        aria-haspopup="listbox"
        :aria-expanded="open"
        :aria-controls="id + 'm'"
        :aria-labelledby="`${id}l ${id}v`"
        :aria-activedescendant="open && at >= 0 ? `${id}o${at}` : undefined"
        :disabled="disabled"
        @click="open ? hide() : show()"
        @keydown="onKey"
        @blur="hide"
      >
        <span :id="id + 'v'">{{ options[chosen]?.label ?? empty }}</span>
        <AppIcon name="chevron" :size="16" />
      </button>
      <!-- A press in the list leaves the focus on the button. -->
      <ul v-if="open" :id="id + 'm'" ref="menu" class="menu" role="listbox" popover="manual" :aria-labelledby="id + 'l'" :style="place" @mousedown.prevent>
        <li v-for="(o, i) in options" :id="`${id}o${i}`" :key="i" role="option" :class="{ at: i === at }" :aria-selected="i === chosen" :aria-disabled="o.disabled || undefined" @mousemove="!o.disabled && at !== i && (at = i)" @click="pick(i)">
          <span>{{ o.label }}</span><small v-if="o.detail">{{ o.detail }}</small><AppIcon name="tick" :size="16" />
        </li>
      </ul>
    </div>
    <span v-if="hint" class="hint">{{ hint }}</span>
  </div>
</template>
