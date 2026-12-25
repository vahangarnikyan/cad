<script setup lang="ts">
import { computed } from 'vue';
import { TYPE_KINDS, type TypeKind } from '../lib/openingTypes';
import { useEditor } from '../stores/editor';
import type { Opening } from '../types';
import SelectField from './ui/SelectField.vue';

/** Which type a window or door has, how many share it, and a way out of that. */
const props = defineProps<{ kind: TypeKind; opening: Opening }>();
const ed = useEditor();
const words = computed(() => TYPE_KINDS[props.kind]);
const type = computed(() => ed.typeOf(props.opening));
const others = computed(() => (type.value ? ed.usesOf(type.value.id).length - 1 : 0));
const types = computed(() => ed.typesOf(props.kind).map((t) => ({ value: t.id, label: t.name, detail: `${t.width.toFixed(2)} × ${t.height.toFixed(2)}, ${ed.usesOf(t.id).length} used` })));
const unused = computed(() => ed.unusedTypes(props.kind).length);
</script>

<template>
  <template v-if="types.length">
    <SelectField :label="kind === 'window' ? 'Window type' : 'Door type'" :options="types" :model-value="type?.id ?? ''" empty="None yet" @update:model-value="ed.setType(opening.id, $event)" />
    <p v-if="others" class="hint">{{ others }} other {{ others === 1 ? `${words.one} has` : `${words.many} have` }} this type and {{ others === 1 ? 'changes' : 'change' }} along with this one.</p>
    <div v-if="others || unused" class="buttons">
      <button v-if="others" type="button" class="btn small" @click="ed.separateType(opening.id)">Make this one separate</button>
      <button v-if="unused" type="button" class="btn small quiet" @click="ed.removeUnusedTypes(kind)">Remove unused types ({{ unused }})</button>
    </div>
  </template>
  <p v-if="!type" class="hint">A plain {{ words.one }}. It gets a type of its own with the first change here{{ types.length ? ', or choose one above' : '' }}.</p>
</template>
