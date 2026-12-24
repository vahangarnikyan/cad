<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { suggestFloorName } from '../lib/floors';
import { useEditor } from '../stores/editor';
import LengthInput from './LengthInput.vue';
import AppAlert from './ui/AppAlert.vue';
import AppDialog from './ui/AppDialog.vue';
import SelectField from './ui/SelectField.vue';
import TextField from './ui/TextField.vue';

const emit = defineEmits<{ close: [] }>();
const ed = useEditor();
const floors = computed(() => ed.project?.floors ?? []);
const ground = computed(() => Math.max(0, floors.value.findIndex((f) => f.id === ed.project?.settings.groundFloor)));
const nameAt = (index: number) => suggestFloorName(floors.value.map((f) => f.name), index, ground.value);

const top = floors.value.length;
const form = reactive({ index: top, name: nameAt(top), ceilingHeight: floors.value[top - 1]?.ceiling_height ?? 2.7, copyFrom: '' });
/** From the top down, as the floors lie on each other. */
const places = computed(() =>
  Array.from({ length: floors.value.length + 1 }, (_, i) => floors.value.length - i).map((index) => ({
    value: index,
    label: index ? `Above ${floors.value[index - 1].name}` : `Below ${floors.value[0]?.name}`,
  })),
);
const drawn = computed(() => floors.value.filter((f) => f.design.walls.length));

// The suggested name follows the position until it is changed by hand.
watch(
  () => form.index,
  (now, before) => {
    if (!form.name || form.name === nameAt(before)) form.name = nameAt(now);
  },
);

const busy = ref(false);
const error = ref('');
async function add() {
  busy.value = true;
  error.value = '';
  try {
    await ed.addFloor({ ...form, copyFrom: form.copyFrom || null });
    emit('close');
  } catch (err) {
    error.value = (err as Error).message;
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <AppDialog title="Add a floor" @close="emit('close')" @submit="add">
    <SelectField v-model="form.index" label="Position" :options="places" />
    <TextField v-model.trim="form.name" label="Name" required maxlength="60" v-focus />
    <LengthInput label="Ceiling height" :value="form.ceilingHeight" :min="1.5" :max="20" required @change="(m) => (form.ceilingHeight = m ?? form.ceilingHeight)" />
    <SelectField v-if="drawn.length" v-model="form.copyFrom" label="Start with" :options="[{ value: '', label: 'An empty floor' }, ...drawn.map((f) => ({ value: f.id, label: `Walls, doors, windows, columns, beams and shafts of ${f.name}` }))]" :hint="form.copyFrom ? 'The scale is copied too. Wiring, room names and the plan image are not.' : undefined" />
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <template #action><button class="btn primary" :disabled="busy">Add floor</button></template>
  </AppDialog>
</template>
