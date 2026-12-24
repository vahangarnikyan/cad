<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAction } from '../../composables/useAction';
import { parseLength, toUnit, type Unit } from '../../lib/units';
import type { Texture } from '../../types';
import AppAlert from './AppAlert.vue';
import AppIcon from './AppIcon.vue';
import TextField from './TextField.vue';

/** Pictures to choose one from, to add to and to change. Knows nothing about the server: the admin app has it too. */
const props = defineProps<{
  textures: Texture[] | null;
  src: (t: Texture) => string;
  unit: Unit;
  /** Whether it can be changed and deleted here. */
  own: (t: Texture) => boolean;
  upload: (file: File) => Promise<Texture>;
  change: (id: string, patch: Partial<Pick<Texture, 'name' | 'tile_width'>>) => Promise<unknown>;
  remove: (id: string) => Promise<unknown>;
}>();
const chosen = defineModel<string | null>({ required: true });

const { busy, error, run } = useAction();
const over = ref(false);
const deleting = ref(false);
const texture = computed(() => props.textures?.find((t) => t.id === chosen.value) ?? null);
const groups = computed(() => {
  const all = props.textures ?? [];
  const own = all.filter(props.own);
  const rest = all.filter((t) => !props.own(t));
  return [{ title: 'Your textures', list: own }, { title: 'For everybody', list: rest }].filter((g) => g.list.length);
});
watch(chosen, () => (deleting.value = false));

async function add(file?: File) {
  over.value = false;
  if (file) await run(async () => void (chosen.value = (await props.upload(file)).id));
}
function onFile(e: Event) {
  const input = e.target as HTMLInputElement;
  void add(input.files?.[0]);
  // The same file can be chosen again.
  input.value = '';
}
async function save(e: Event, patchOf: (text: string) => Partial<Pick<Texture, 'name' | 'tile_width'>> | null, now: (t: Texture) => string | number) {
  const field = e.target as HTMLInputElement;
  const { id } = texture.value!;
  const patch = patchOf(field.value);
  if (patch) await run(() => props.change(id, patch));
  // Shows what it became, also when that is the same as before.
  if (texture.value?.id === id) field.value = String(now(texture.value));
}
const widthOf = (t: Texture) => toUnit(t.tile_width, props.unit);
const saveName = (e: Event) => save(e, (text) => (text.trim() ? { name: text.trim() } : null), (t) => t.name);
const saveWidth = (e: Event) =>
  save(
    e,
    (text) => {
      const m = parseLength(text, props.unit);
      return m && m > 0 ? { tile_width: Math.min(50, Math.max(0.01, m)) } : null;
    },
    widthOf,
  );
async function drop() {
  const { id } = texture.value!;
  if (await run(() => props.remove(id))) chosen.value = null;
}
</script>

<template>
  <div class="library">
    <AppAlert v-if="error" tone="danger">{{ error }}</AppAlert>
    <label class="upload" :class="{ over }" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="add($event.dataTransfer?.files[0])">
      <AppIcon name="upload" />
      <strong>{{ busy ? 'One moment…' : 'Upload a texture' }}</strong>
      <span class="hint">PNG, JPEG or WebP. Best is a picture that repeats without a visible edge</span>
      <input type="file" accept="image/png,image/jpeg,image/webp" :disabled="busy" @change="onFile" />
    </label>
    <p v-if="textures && !textures.length" class="hint">There are no textures yet.</p>
    <template v-for="g in groups" :key="g.title">
      <div v-if="groups.length > 1" class="part-name">{{ g.title }}</div>
      <div class="textures">
        <button v-for="t in g.list" :key="t.id" type="button" :aria-pressed="t.id === chosen" @click="chosen = t.id"><img :src="src(t)" alt="" loading="lazy" /><span>{{ t.name }}</span></button>
      </div>
    </template>
    <!-- Enter saves the field, and does not press the button of a dialog around it. -->
    <div v-if="texture && own(texture)" :key="texture.id" class="texture-edit" @keydown.enter.prevent="($event.target as HTMLElement).blur()">
      <TextField label="Name" :value="texture.name" maxlength="80" @change="saveName" />
      <TextField label="Usual width of one picture" type="number" step="any" :value="widthOf(texture)" :unit="unit" hint="Walls and floors that have it already stay as they are" @change="saveWidth" />
      <div v-if="!deleting"><button type="button" class="btn small quiet danger" :disabled="busy" @click="deleting = true" @keydown.enter.stop>Delete</button></div>
      <AppAlert v-else tone="warning" :title="`Delete “${texture.name}”?`">
        It can no longer be chosen. Walls and floors that have it keep it.
        <template #action>
          <div class="buttons">
            <button type="button" class="btn small danger" :disabled="busy" @click="drop" @keydown.enter.stop>Delete</button>
            <button type="button" class="btn small" @click="deleting = false" @keydown.enter.stop>Keep</button>
          </div>
        </template>
      </AppAlert>
    </div>
  </div>
</template>
