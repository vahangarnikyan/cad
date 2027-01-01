<script setup lang="ts">
import { computed, ref } from 'vue';
import type { CeilingStep } from '../lib/ceilings';
import type { CeilingCover, FloorPatch } from '../lib/patches';
import { canCount } from '../lib/patterns';
import { tileSize, type Surface } from '../lib/tiles';
import type { FacePatch } from '../lib/walls/patches';
import { useEditor } from '../stores/editor';
import type { Look, Texture } from '../types';
import ColorChoice from './ColorChoice.vue';
import LengthInput from './LengthInput.vue';
import TileSettings from './TileSettings.vue';
import TextureDialog from './TextureDialog.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';
import SelectField from './ui/SelectField.vue';

/** The color or texture of a wall face, of a floor, of a ceiling, or of the piece of it that was selected, or of an upright face between two ceilings: one of the four is given. */
const props = defineProps<{ patch?: FacePatch; ground?: FloorPatch; ceiling?: CeilingCover; side?: CeilingStep }>();
const ed = useEditor();
type Placed = NonNullable<Look['texture']>;

/** What is on the walls, on the floors, or on the ceiling. */
const finishes = computed((): Map<string, Look> => (props.ground ? ed.flooringOf(ed.floor!) : props.ceiling ? ed.ceilingLooksOf(ed.floor!) : ed.finishesOf(ed.floor!)));
const finish = computed((): Look | undefined => props.side ? props.side.own : finishes.value.get((props.ground ?? props.ceiling ?? props.patch!).key));
const kind = computed(() => (finish.value?.texture ? 'texture' : finish.value?.color ? 'color' : 'none'));
const KINDS: { value: 'none' | 'color' | 'texture'; label: string }[] = [
  { value: 'none', label: props.side ? 'Same as ceiling' : 'None' },
  { value: 'color', label: 'Color' },
  { value: 'texture', label: 'Texture' },
];
const choosing = ref(false);
const paint = (look: Look | null) => (props.side ? ed.setSideLook([props.side], look) : props.ground ? ed.setFlooring([props.ground], look) : props.ceiling ? ed.setCeilingLook([props.ceiling], look) : ed.setFinish([props.patch!], look));
/** One of several pieces that cuts make. */
const divided = computed(() => !!(props.patch ?? props.ground ?? props.ceiling)?.divided);
function setKind(k: 'none' | 'color' | 'texture') {
  if (k === kind.value) return;
  if (k === 'none') paint(null);
  else if (k === 'color') paint({ color: ed.colors[0] ?? '#e6dfd1' });
  else choosing.value = true;
}

const texture = computed(() => finish.value?.texture);
const picture = computed(() => texture.value && ed.textures.get(texture.value.asset));
/** Whether its tiles are known one by one. */
const tiled = computed(() => {
  const setup = picture.value && ed.project!.settings.tiles?.[picture.value.id];
  return !!setup && canCount(tileSize(texture.value!.width, picture.value!.height / picture.value!.width, setup));
});
const place = (patch: Partial<Placed>) => texture.value && paint({ texture: { ...texture.value, ...patch } });
const setWidth = (m: number | null) => m && m > 0 && place({ width: Math.min(50, Math.max(0.01, Math.round(m * 1000) / 1000)) });
function use(t: Texture) {
  choosing.value = false;
  // Another texture goes in the same place, in its own size.
  const now: Omit<Placed, 'asset' | 'width'> = texture.value ?? { turn: 0, corner: 'bl', x: 0, y: 0 };
  paint({ texture: { ...now, asset: t.id, width: texture.value?.asset === t.id ? texture.value.width : t.tile_width } });
}
const TURNS = ([0, 90, 180, 270] as const).map((value) => ({ value, label: `${value}°` }));
const CORNERS: { value: Placed['corner']; label: string }[] = [
  { value: 'bl', label: 'Bottom left' },
  { value: 'tl', label: 'Top left' },
  { value: 'tr', label: 'Top right' },
  { value: 'br', label: 'Bottom right' },
];

const surface = computed((): Surface | undefined => {
  if (props.patch) return { patch: props.patch };
  if (props.ceiling) return { ceiling: props.ceiling };
  if (props.side) return { side: props.side };
  const ground = ed.groundsShown(ed.floor!).find((g) => g.area.key === props.ground!.key);
  return ground && { ground };
});
const around = computed(() => (props.patch ? ed.wallPatchesOf(ed.floor!).filter((p) => p.face.area?.key === props.patch!.face.area?.key) : []));
const others = computed(() => (props.ground ? ed.floorPatchesOf(ed.floor!).filter((a) => !a.shaft) : props.ceiling ? ed.coversOf(ed.floor!) : around.value));
/** The upright faces of the same part. */
const sides = computed(() => ed.ceilings.find((c) => c.key === props.side?.part)?.steps ?? []);
/** Without a finish here, there may be nothing to remove from the others. */
const canSpread = computed(() => props.side ? sides.value.length > 1 && (kind.value !== 'none' || sides.value.some((s) => s.own)) : others.value.length > 1 && (kind.value !== 'none' || others.value.some((x) => finishes.value.has(x.key))));
const everywhere = computed(() => (props.side ? 'all vertical faces of this ceiling' : props.ground ? 'all rooms on this floor' : props.ceiling ? 'all ceilings on this floor' : props.patch!.face.area ? 'the whole room' : 'all outside walls'));
function paintAround() {
  const { color, texture: t } = finish.value ?? {};
  const look = color || t ? { color, texture: t } : null;
  if (props.side) ed.setSideLook(sides.value, look);
  else if (props.ground) ed.setFlooring(ed.floorPatchesOf(ed.floor!), look);
  else if (props.ceiling) ed.setCeilingLook(ed.coversOf(ed.floor!), look);
  else ed.setFinish(around.value, look);
}
</script>

<template>
  <fieldset class="edits" :disabled="ed.readOnly">
    <h3>{{ (ground ? 'Floor finish' : 'Finish') + (divided ? ' of this piece' : '') }}</h3>
    <ChoiceGroup label="Finish" :options="KINDS" :model-value="kind" @update:model-value="setKind" />
    <ColorChoice v-if="kind === 'color'" :color="finish!.color!" @choose="(color) => paint({ color })" />
    <template v-else-if="texture">
      <div class="texture-now">
        <img v-if="picture" :src="`/uploads/${picture.file}`" alt="" />
        <span>{{ picture?.name ?? 'This texture is gone' }}</span>
        <button type="button" class="btn small" @click="choosing = true">Change</button>
      </div>
      <div class="texture-size">
        <LengthInput label="Width of one picture" :value="texture.width" :min="0.01" :max="50" @change="setWidth" />
        <div class="group">
          <IconButton icon="minus" label="Smaller" tip="up" @click="setWidth(texture.width / 1.1)" />
          <IconButton icon="plus" label="Larger" tip="up" @click="setWidth(texture.width * 1.1)" />
        </div>
      </div>
      <ChoiceGroup caption label="Turned" :options="TURNS" :model-value="texture.turn" @update:model-value="place({ turn: $event })" />
      <SelectField label="Starts in" :options="CORNERS" :model-value="texture.corner" :disabled="ed.readOnly" :hint="ground ? 'As seen from above, as on the plan' : ceiling ? 'As seen from below, with the top of the plan up' : side ? 'As seen from in front of the face' : 'As seen from in front of the wall'" @update:model-value="place({ corner: $event })" />
      <div class="texture-shift">
        <LengthInput label="Shift right" :value="texture.x" @change="(m) => place({ x: m ?? 0 })" />
        <LengthInput label="Shift up" :value="texture.y" @change="(m) => place({ y: m ?? 0 })" />
      </div>
      <label v-if="divided" class="check"><input type="checkbox" :checked="!!texture.whole" @change="(e) => place({ whole: (e.target as HTMLInputElement).checked || undefined })" /><span>Continue across cuts<small>Starts in the corner of the whole {{ ground ? 'floor' : ceiling ? 'ceiling' : 'wall' }}, not of this piece</small></span></label>
      <label v-if="divided && tiled" class="check"><input type="checkbox" :checked="!!texture.fullTiles" @change="(e) => place({ fullTiles: (e.target as HTMLInputElement).checked || undefined })" /><span>Keep edge tiles whole<small>Tiles go on across the cut until they are complete; what is beside them starts there</small></span></label>
      <TileSettings v-if="picture && surface" :surface="surface" :finish="finish!" :picture="picture" @pattern="place({ pattern: $event })" />
    </template>
    <div v-if="canSpread" class="buttons"><button type="button" class="btn small" @click="paintAround">{{ kind === 'none' ? 'Remove from' : 'Apply to' }} {{ everywhere }}</button></div>
  </fieldset>
  <TextureDialog v-if="choosing" :current="texture?.asset" @close="choosing = false" @use="use" />
</template>
