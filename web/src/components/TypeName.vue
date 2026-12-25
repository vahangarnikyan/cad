<script setup lang="ts">
import type { AnyType, TypeKind } from '../lib/openingTypes';
import { useEditor } from '../stores/editor';
import TextField from './ui/TextField.vue';

/** The name of a type; no two are the same. opening: one that has it. */
const props = defineProps<{ kind: TypeKind; opening: string; type: AnyType }>();
const ed = useEditor();
function rename(e: Event) {
  const field = e.target as HTMLInputElement;
  const name = field.value.trim().slice(0, 40);
  if (name && name !== props.type.name) {
    if (ed.typesOf(props.kind).some((t) => t.name === name)) ed.flash('There is another type with this name.', 'error');
    else ed.changeType(props.opening, { name });
  }
  field.value = ed.typesOf(props.kind).find((t) => t.id === props.type.id)?.name ?? '';
}
</script>

<template>
  <TextField label="Name" :value="type.name" maxlength="40" @change="rename" />
</template>
