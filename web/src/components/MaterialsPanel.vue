<script setup lang="ts">
import { computed, ref } from 'vue';
import { materialsOf, type FinishedSurface, type Material } from '../lib/tiles';
import { lengthText } from '../lib/units';
import { openingHeight } from '../lib/walls/openings';
import { effectiveScale } from '../lib/wiring';
import { DOOR_MATERIALS, DOOR_OPENS, PLAIN_DOOR, doorTypeOf, handText, isHanded, isMirrored } from '../lib/doors';
import { lookFrom } from '../lib/openingTypes';
import { MATERIALS, PLAIN, archOf, glassSize, typeOf } from '../lib/windows';
import { useEditor } from '../stores/editor';
import type { DoorType, WindowType } from '../types';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import { CATEGORIES, type Look as FurnitureLook } from '../lib/furniture';
import FurniturePicture from './FurniturePicture.vue';
import DoorPicture from './DoorPicture.vue';
import WindowPicture from './WindowPicture.vue';

/** What the finishes of all walls, floors and ceilings take: tiles to buy, and surfaces. */
const ed = useEditor();
const scope = ref<'floor' | 'house'>('house');
const several = computed(() => ed.project!.floors.length > 1);
const wholeName = computed(() => (ed.project!.type === 'house' ? 'Whole house' : 'Whole building'));
const floors = computed(() => (scope.value === 'house' ? ed.project!.floors : [ed.floor!]));
const surfaces = computed(() =>
  floors.value.flatMap((floor): FinishedSurface[] => {
    const [walls, grounds, ceilings] = [ed.finishesOf(floor), ed.flooringOf(floor), ed.ceilingLooksOf(floor)];
    return [
      ...ed.wallsShown(floor).flatMap((patch) => (walls.has(patch.key) ? [{ floor, patch, finish: walls.get(patch.key)! }] : [])),
      ...ed.groundsShown(floor).flatMap((ground) => (grounds.has(ground.area.key) ? [{ floor, ground, finish: grounds.get(ground.area.key)! }] : [])),
      ...ed.coversShown(floor).flatMap((ceiling) => (ceilings.has(ceiling.key) ? [{ floor, ceiling, finish: ceilings.get(ceiling.key)! }] : [])),
      ...ed.ceilingsOf(floor).flatMap((ceiling) => ceiling.steps.flatMap((side) => (side.own ? [{ floor, side, finish: side.own }] : []))),
    ];
  }),
);
/** Doors by type, with left and right apart where that makes another door; those without a type by size. */
const roomDoors = computed(() => {
  const found = new Map<string, { key: string; type?: DoorType; look: Omit<DoorType, 'id' | 'name' | 'width' | 'height' | 'arch'>; width: number; height: number; mirrored: boolean; hand: string; n: number; rough: boolean }>();
  for (const f of floors.value) for (const o of f.design.openings) {
    if (o.type !== 'door') continue;
    const type = doorTypeOf(o, ed.doorTypes);
    const [width, height] = type ? [type.width, type.height] : [o.width * effectiveScale(f), openingHeight(o)];
    const look = type ?? ({ ...lookFrom(o, width), ...PLAIN_DOOR } as DoorType);
    const handed = isHanded(look);
    const mirrored = handed && isMirrored(o);
    const key = `${type?.id ?? `${width.toFixed(2)} ${height.toFixed(2)} ${!f.scale}`} ${mirrored}`;
    const known = found.get(key);
    if (known) known.n++;
    else found.set(key, { key, type, look, width, height, mirrored, hand: handed ? handText(look, mirrored) : '', n: 1, rough: !type && !f.scale });
  }
  const names = new Intl.Collator(undefined, { numeric: true });
  return [...found.values()].sort((a, b) => Number(!!b.type) - Number(!!a.type) || names.compare(a.type?.name ?? '', b.type?.name ?? '') || Number(a.mirrored) - Number(b.mirrored) || b.n - a.n);
});
/** Access doors in the ceilings, by size and color. */
const doors = computed(() => {
  const count = new Map<string, { size: string; color?: string; n: number }>();
  for (const f of floors.value) for (const h of ed.hatchesOf(f)) {
    const size = `${len(h.width)} × ${len(h.depth)}`;
    const key = `${size} ${h.color}`;
    count.set(key, { size, color: h.color, n: (count.get(key)?.n ?? 0) + 1 });
  }
  return [...count.values()];
});
/** Windows by type; those without one by size. */
const windows = computed(() => {
  const found = new Map<string, { key: string; type?: WindowType; look: Pick<WindowType, 'layout' | 'profile' | 'inside' | 'outside' | 'panes'>; width: number; height: number; n: number; rough: boolean }>();
  for (const f of floors.value) for (const o of f.design.openings) {
    if (o.type !== 'window') continue;
    const type = typeOf(o, ed.windowTypes);
    const [width, height] = type ? [type.width, type.height] : [o.width * effectiveScale(f), openingHeight(o)];
    const key = type?.id ?? `${width.toFixed(2)} ${height.toFixed(2)} ${!f.scale}`;
    const known = found.get(key);
    if (known) known.n++;
    else found.set(key, { key, type, look: type ?? PLAIN, width, height, n: 1, rough: !type && !f.scale });
  }
  const names = new Intl.Collator(undefined, { numeric: true });
  return [...found.values()]
    .map((x) => ({ ...x, glass: glassSize({ ...x.look, width: x.width, height: x.height, arch: x.type?.arch }) }))
    .sort((a, b) => Number(!!b.type) - Number(!!a.type) || names.compare(a.type?.name ?? '', b.type?.name ?? '') || b.n - a.n);
});
/** Furniture by type; without one, it is as plain as its category. */
const furniture = computed(() => {
  const found = new Map<string, { key: string; name: string; look: FurnitureLook; n: number }>();
  for (const f of floors.value) for (const x of f.design.furniture ?? []) {
    const type = ed.furnitureTypes.find((t) => t.id === x.type);
    const key = type?.id ?? x.category;
    const known = found.get(key);
    if (known) known.n++;
    else found.set(key, { key, name: type?.name ?? 'No type yet', look: ed.lookOfFurniture(x), n: 1 });
  }
  const order = Object.keys(CATEGORIES);
  const names = new Intl.Collator(undefined, { numeric: true });
  return [...found.values()].sort((a, b) => order.indexOf(a.look.model.category) - order.indexOf(b.look.model.category) || names.compare(a.name, b.name));
});
const sizeOfLook = ({ model, values }: FurnitureLook) => {
  const { width, depth, height } = model.size(values);
  return [width, depth, height].map(len).join(' × ');
};
const allGlass = computed(() => windows.value.reduce((sum, x) => sum + x.glass * x.n, 0));
/** Walls, floors and ceilings apart, those that there are. */
const sizesOf = (m: Material) => [{ label: 'Walls', size: m.walls }, { label: 'Floors', size: m.floors }, { label: 'Ceilings', size: m.ceilings }].filter((x) => x.size > 0);
const lines = computed(() => {
  const ratioOf = (id: string) => {
    const t = ed.textures.get(id);
    return t && t.height / t.width;
  };
  return materialsOf(surfaces.value, ed.project!.settings.tiles, ratioOf);
});
const tiles = computed(() => lines.value.filter((m) => m.count));
const rest = computed(() => lines.value.filter((m) => !m.count));
const unscaled = computed(() => [...new Set(surfaces.value.filter((f) => !f.floor.scale).map((f) => f.floor.name))]);
const about = computed(() => (unscaled.value.length ? '≈ ' : ''));
const picture = (m: Material) => (m.asset ? ed.textures.get(m.asset) : undefined);
const nameOf = (m: Material) => m.color ?? picture(m)?.name ?? 'A texture that is gone';
const setupOf = (m: Material) => ed.project!.settings.tiles![m.asset!];
const len = (m: number) => lengthText(m, ed.prefs.units);
</script>

<template>
  <section class="panel">
    <h3>{{ several && scope === 'house' ? wholeName : ed.floor!.name }}</h3>
    <ChoiceGroup v-if="several" v-model="scope" label="Show" :options="[{ value: 'floor' as const, label: 'This floor' }, { value: 'house' as const, label: wholeName }]" />
    <p v-if="!lines.length" class="hint">No wall, floor or ceiling has a color or a texture yet. Select one in 3D to give it one.</p>
    <AppAlert v-else-if="unscaled.length" tone="warning">No scale set on {{ unscaled.join(', ') }}, so the numbers are rough.</AppAlert>
  </section>
  <section v-for="m in tiles" :key="m.key" class="panel">
    <div class="texture-now">
      <img v-if="picture(m)" :src="`/uploads/${picture(m)!.file}`" alt="" />
      <span><strong>{{ nameOf(m) }}</strong><br /><span class="hint">{{ len(m.tile!.w) }} × {{ len(m.tile!.h) }}{{ m.joint ? `, ${+(m.joint * 1000).toFixed(1)} mm joints` : '' }}</span></span>
    </div>
    <dl class="values">
      <div v-for="x in sizesOf(m)" :key="x.label"><dt>{{ x.label }}</dt><dd>{{ about }}{{ x.size.toFixed(1) }} m²</dd></div>
      <div><dt>Whole tiles</dt><dd>{{ about }}{{ m.count!.whole }}</dd></div>
      <div><dt>Cut pieces</dt><dd>{{ about }}{{ m.count!.cut }}</dd></div>
      <div><dt>Tiles needed</dt><dd>{{ about }}{{ m.count!.tiles }}</dd></div>
      <div><dt>To buy, with {{ setupOf(m).reserve }}% reserve</dt><dd>{{ about }}{{ m.count!.buy }}</dd></div>
      <div v-if="m.count!.boxes"><dt>Boxes of {{ setupOf(m).perBox }}</dt><dd>{{ about }}{{ m.count!.boxes }}</dd></div>
    </dl>
  </section>
  <section v-if="rest.length" class="panel">
    <h3>{{ tiles.length ? 'Other finishes' : 'Finishes' }}</h3>
    <table class="table">
      <tbody>
        <tr v-for="m in rest" :key="m.key"><td><i v-if="m.color" class="swatch" :style="{ '--c': m.color }"></i>{{ nameOf(m) }}<span v-if="m.tile" class="hint"> (tiles too small to count)</span></td><td class="num"><div v-for="x in sizesOf(m)" :key="x.label"><span class="hint">{{ x.label }}</span> {{ about }}{{ x.size.toFixed(1) }} m²</div></td></tr>
      </tbody>
    </table>
  </section>
  <section v-if="doors.length" class="panel">
    <h3>Access doors in ceilings</h3>
    <dl class="values"><div v-for="{ size, color, n } in doors" :key="`${size} ${color}`"><dt>{{ size }}<template v-if="color"> <i class="swatch" :style="{ '--c': color }"></i>{{ color }}</template></dt><dd>{{ n }}</dd></div></dl>
  </section>
  <section v-if="roomDoors.length" class="panel">
    <h3>Doors</h3>
    <div v-for="x in roomDoors" :key="x.key" class="window-row">
      <span class="thumb"><DoorPicture :look="x.look" :width="x.width" :height="x.height" :arch="x.type && archOf(x.type)" :mirrored="x.mirrored" :room="[50, 50]" /></span>
      <span>
        <strong>{{ x.type?.name ?? 'No type yet' }}</strong> · {{ x.n }} {{ x.n === 1 ? 'piece' : 'pieces' }}<template v-if="x.hand">, {{ x.hand }}</template><br />
        {{ x.rough ? '≈ ' : '' }}{{ len(x.width) }} × {{ len(x.height) }}<br />
        <span v-if="x.type" class="hint">{{ DOOR_OPENS[x.type.opens] }}, {{ DOOR_MATERIALS[x.type.material].label.toLowerCase() }}</span>
      </span>
    </div>
    <p class="hint">Left and right are as seen from the side that a door opens to. Sizes are those of the opening in the wall.</p>
  </section>
  <section v-if="windows.length" class="panel">
    <h3>Windows</h3>
    <div v-for="x in windows" :key="x.key" class="window-row">
      <span class="thumb"><WindowPicture :look="x.look" :width="x.width" :height="x.height" :arch="x.type && archOf(x.type)" :room="[50, 50]" /></span>
      <span>
        <strong>{{ x.type?.name ?? 'No type yet' }}</strong> · {{ x.n }} {{ x.n === 1 ? 'piece' : 'pieces' }}<br />
        {{ x.rough ? '≈ ' : '' }}{{ len(x.width) }} × {{ len(x.height) }}<br />
        <span class="hint"><template v-if="x.type">{{ MATERIALS[x.type.material].label }}, {{ x.type.panes === 3 ? 'triple' : 'double' }} glass, </template>{{ x.glass.toFixed(2) }} m² glass each</span>
      </span>
    </div>
    <dl class="values"><div><dt>All glass</dt><dd>{{ allGlass.toFixed(1) }} m²</dd></div></dl>
  </section>
  <section v-if="furniture.length" class="panel">
    <h3>Furniture</h3>
    <div v-for="x in furniture" :key="x.key" class="window-row">
      <span class="thumb"><FurniturePicture :look="x.look" :size="[50, 40]" /></span>
      <span>
        <strong>{{ x.name }}</strong> · {{ x.n }} {{ x.n === 1 ? 'piece' : 'pieces' }}<br />
        {{ sizeOfLook(x.look) }}<br />
        <span class="hint">{{ CATEGORIES[x.look.model.category].label }}, {{ x.look.model.label.replace(/^\w(?!-)/, (c) => c.toLowerCase()) }}</span>
      </span>
    </div>
    <p class="hint">Width, depth and height.</p>
  </section>
  <section v-if="tiles.length" class="panel">
    <p class="hint">Pieces are cut from leftovers where they fit, with 3 mm for the saw. Floors go on to the middle of a doorway. Sides of window and door openings are not included.</p>
  </section>
</template>
