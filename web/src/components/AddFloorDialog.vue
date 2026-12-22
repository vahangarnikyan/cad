<script setup lang="ts">
import { computed, reactive, ref, watch } from 'vue';
import { suggestFloorName } from '../lib/floors';
import { useEditor } from '../stores/editor';
import LengthInput from './LengthInput.vue';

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
    index,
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
  <div class="overlay" @pointerdown.self="emit('close')" @keydown.esc="emit('close')">
    <form class="dialog narrow" @submit.prevent="add">
      <h2>Add floor</h2>
      <label class="field">
        <span>Position</span>
        <select v-model="form.index">
          <option v-for="p in places" :key="p.index" :value="p.index">{{ p.label }}</option>
        </select>
      </label>
      <label class="field">
        <span>Name</span>
        <input v-model.trim="form.name" type="text" required maxlength="60" v-focus />
      </label>
      <label class="field">
        <span>Ceiling height, {{ ed.prefs.units }}</span>
        <LengthInput :value="form.ceilingHeight" :min="1.5" :max="20" required @change="(m) => (form.ceilingHeight = m ?? form.ceilingHeight)" />
      </label>
      <label v-if="drawn.length" class="field">
        <span>Start with</span>
        <select v-model="form.copyFrom">
          <option value="">An empty floor</option>
          <option v-for="f in drawn" :key="f.id" :value="f.id">Walls, doors and windows of {{ f.name }}</option>
        </select>
      </label>
      <p v-if="form.copyFrom" class="muted small">The scale is copied too. Wiring, room names and the plan image are not.</p>
      <p v-if="error" class="callout error">{{ error }}</p>
      <div class="dialog-actions">
        <button class="btn" type="button" @click="emit('close')">Cancel</button>
        <button class="btn primary" type="submit" :disabled="busy">Add floor</button>
      </div>
    </form>
  </div>
</template>
