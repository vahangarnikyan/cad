<script setup lang="ts">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { hitGround, inFrame, laidFor, reachOf, rimOf, withinRect, type Laid } from '../lib/flooring';
import type { Hatch } from '../lib/hatches';
import { isInside, ringsOf, type Region } from '../lib/regions';
import { DEFAULT_SLAB, floorAbove } from '../lib/floors';
import { hitCeiling, stepPanel, type CeilingSheet, type CeilingStep } from '../lib/ceilings';
import { groundFloor, linedUp, wiredDesign } from '../lib/risers';
import { spaceCables, type SpaceCable } from '../lib/space/cables';
import { elementSolids } from '../lib/space/elements';
import { floorOffset, toMeters, type Plate, type Prism, type Solid, type SpaceLayer } from '../lib/space/place';
import { panelPoints, rimPanels, rowPanels, startsLeft, texturePoint, withJoints, type Side } from '../lib/space/coats';
import { footOf, heightOf, hitFace, type Panel } from '../lib/space/faces';
import { slabPrisms } from '../lib/space/slabs';
import { leafPose, type LeafMove } from '../lib/space/leaves';
import { gapsBeside, hitOpening, openingSpots, wallPoint, type Edge, type OpeningSpot } from '../lib/space/openings';
import { beamPrisms, columnPrisms, doorParts, openingSolids, wallArches, wallPrisms, windowPlates, type DoorParts } from '../lib/space/walls';
import { underArch } from '../lib/arch';
import { doorTypeOf } from '../lib/doors';
import { lengthText } from '../lib/units';
import { projectOnSegment } from '../lib/geometry';
import { useCutInSpace, type CutSurface } from '../composables/useCutInSpace';
import { useOpeningInSpace, type Draft, type Sight } from '../composables/useOpeningInSpace';
import { useSeparatorDrag } from '../composables/useSeparatorDrag';
import { canCount, tileGrid } from '../lib/patterns';
import { JOINT_COLOR, tileSize } from '../lib/tiles';
import { effectiveScale } from '../lib/wiring';
import { areaAt, footprint, type Area } from '../lib/areas';
import { EYE, beforeDoor, doorsNear, freeNear, gapBarriers, levelAt, shifted, stairWay, walkBy, walkWorld, wayOf, widestView, type Storey, type WalkWorld } from '../lib/space/walk';
import { guardPieces, stairPieces, trianglesOf, type Slant } from '../lib/space/stairs';
import { guardEdges, openEdges } from '../lib/stairs';
import type { Shade } from '../lib/picture';
import { trianglesIn, type Piece } from '../lib/furniture/kit/pieces';
import { AGAINST, furniturePrisms, piecesAt } from '../lib/furniture/place';
import { wallSegments } from '../lib/walls/model';
import { mountAt } from '../lib/walls/mounts';
import type { Face } from '../lib/walls/faces';
import { hitPatch } from '../lib/walls/patches';
import { asWalls } from '../lib/walls/separators';
import { columnsAsWalls } from '../lib/structure';
import { useEditor, type Tool } from '../stores/editor';
import type { Floor, Look, Pt, Pt3, TileSetup } from '../types';
import { cutWalls, roomPoints, wallKey, wallsInFront, type Eye } from '../lib/space/cutaway';
import { SIDES, turnView, viewBetween, type Axes, type SideId, type View } from '../lib/view';
import SpaceCube from './SpaceCube.vue';
import SpaceHandles, { type Overlay } from './SpaceHandles.vue';
import AppAlert from './ui/AppAlert.vue';
import ChoiceGroup from './ui/ChoiceGroup.vue';
import IconButton from './ui/IconButton.vue';
import SelectField from './ui/SelectField.vue';

/** The building in 3D, to look at, to select wall faces and floors in, and to work with doors and windows. Shapes come from lib/space in meters with z up; here, y is up and z is the plan's y. */
const ed = useEditor();
const canvas = ref<HTMLCanvasElement>();
const failed = ref(false);

// ---- what is shown
type Camera = 'perspective' | 'isometric' | 'top' | 'walk';
const CAMERAS: { value: Camera; label: string }[] = [
  { value: 'perspective', label: 'Perspective' },
  { value: 'isometric', label: 'Isometric' },
  { value: 'top', label: 'Top' },
  { value: 'walk', label: 'Walk' },
];
const camera = ref<Camera>('perspective');
/** Inside, everything is as it would be there, whatever is chosen for the other cameras. */
const walking = computed(() => camera.value === 'walk');
const view = computed(() => (walking.value ? { ...ed.view, walls: true, structure: true, ceilings: true, openings: true } : ed.view));
type Scope = 'all' | 'upTo' | 'one';
const scope = ref<Scope>('upTo');
const SCOPES: { value: Scope; label: string }[] = [
  { value: 'all', label: 'All floors' },
  { value: 'upTo', label: 'Up to this one' },
  { value: 'one', label: 'Only this one' },
];
const showWiring = computed(() => ed.mode === 'wiring');
/** Cables run along and in the walls: in Wiring, those start out see-through. */
type WallMode = 'solid' | 'front' | 'clear';
const wallMode = ref<WallMode>(showWiring.value ? 'clear' : 'solid');
watch(showWiring, (on) => (wallMode.value = on ? 'clear' : 'solid'));
const wallLook = computed(() => (walking.value ? 'solid' : wallMode.value));
const seeThrough = computed(() => wallLook.value === 'clear');
const WALLS: { value: WallMode; label: string; hint?: string }[] = [
  { value: 'solid', label: 'Solid' },
  { value: 'front', label: 'Hide in front' },
  { value: 'clear', label: 'See-through' },
];
const DOORS = [
  { value: false, label: 'Doors closed' },
  { value: true, label: 'Doors open' },
];
const floors = computed(() => {
  const active = ed.project!.floors.find((f) => f.id === ed.spaceFloorId) ?? ed.floor!;
  return ed.project!.floors.filter((f) => walking.value || scope.value === 'all' || f.id === active.id || (scope.value === 'upTo' && f.idx < active.idx));
});
const empty = computed(() => floors.value.every((f) => !f.design.walls.length && !(showWiring.value && f.design.elements.length)));
/** Floors that may be drawn in the wrong place. */
const loose = computed(() => {
  const ground = groundFloor(ed.project!);
  return floors.value.length > 1 ? floors.value.filter((f) => f.design.walls.length && !linedUp(f, ground)).map((f) => f.name) : [];
});

type PrismKind = 'wall' | 'slab' | 'column' | 'beam';
type Upright = Pick<CeilingStep, 'a' | 'b' | 'normal' | 'bottom' | 'top'>;
/** Per floor, its shapes in two parts that change apart from each other. */
interface Part {
  key: string;
  floor: string;
  prisms: { kind: PrismKind; list: Prism[] }[];
  ceilings: { scale: number; list: (Pick<CeilingSheet, 'level' | 'thickness' | 'regions'> & { steps: Upright[] })[]; doors: Pick<Hatch, 'leaf' | 'level' | 'thickness'>[] };
  solids: Solid[];
  arches: Omit<Plate, 'color'>[];
  /** Windows with a type. */
  plates: Plate[];
  doors: DoorParts[];
  /** Those that start here. */
  stairs: { id: string; pieces: Slant[] }[];
  /** Around the openings of those that arrive here. */
  guards: Slant[];
  /** wall: where it hangs, with its floor. */
  furniture: { id: string; pieces: Piece[]; wall?: string }[];
  cables: SpaceCable[];
}
/** The openings for stairs in the floor, in meters. */
const gapRings = (f: Floor) => ringsOf(ed.gapsIn(f)).map((ring) => ring.map((p) => toMeters(p, effectiveScale(f))));
function guardsOf(f: Floor): Slant[] {
  const arriving = ed.stairways.get(f.id)?.arriving ?? [];
  if (!arriving.length) return [];
  const scale = effectiveScale(f);
  const rings = gapRings(f);
  return arriving.flatMap((a) => guardPieces(guardEdges(f, [a]).map(([p, q]) => [toMeters(p, scale), toMeters(q, scale)] as const), (p) => isInside(rings, p), a.placed.stair.railColor));
}
const buildings = computed<Part[]>(() =>
  floors.value.map((f) => ({
    key: f.id + ':building',
    floor: f.id,
    prisms: [
      { kind: 'wall', list: wallPrisms(f) },
      { kind: 'slab', list: slabPrisms(ed.project!, f, ed.gapsIn(f)) },
      { kind: 'column', list: columnPrisms(f) },
      { kind: 'beam', list: beamPrisms(f) },
    ],
    ceilings: { scale: effectiveScale(f), list: ed.ceilingsOf(f).filter((c) => !c.shaft).map(({ level, thickness, laid, steps }) => ({ level: thickness ? level : level - UNDER, thickness, regions: laid.regions, steps: steps.map(({ a, b, normal, bottom, top }) => ({ a, b, normal, bottom, top })) })), doors: ed.hatchesOf(f).map(({ leaf, level, thickness }) => ({ leaf, level, thickness })) },
    solids: openingSolids(f),
    arches: wallArches(f),
    plates: windowPlates(f, ed.windowTypes),
    doors: doorParts(f, ed.doorTypes),
    stairs: (ed.stairways.get(f.id)?.own ?? []).map(({ stair, shape }) => ({ id: stair.id, pieces: stairPieces(stair, shape) })),
    guards: guardsOf(f),
    furniture: [],
    cables: [],
  })),
);
/** Apart from the building, which then does not have to be made again when a color changes. */
const furnishings = computed<Part[]>(() =>
  floors.value.map((f) => {
    const scale = effectiveScale(f);
    const segs = wallSegments(f.design.walls);
    return {
      key: f.id + ':furniture',
      floor: f.id,
      prisms: [],
      ceilings: { scale: 1, list: [], doors: [] },
      solids: [],
      arches: [],
      plates: [],
      doors: [],
      stairs: [],
      guards: [],
      furniture: (f.design.furniture ?? []).map((item) => {
        const look = ed.lookOfFurniture(item);
        const on = look.model.mounted ? mountAt(item, segs, AGAINST / scale) : null;
        return { id: item.id, pieces: piecesAt(item, look, scale, f.ceiling_height), ...(on && { wall: `${f.id} ${wallKey(on.seg)}` }) };
      }),
      cables: [],
    };
  }),
);
const wirings = computed<Part[]>(() => {
  if (!showWiring.value) return [];
  return floors.value.map((f) => {
    const design = f.id === ed.activeFloorId ? ed.wired! : wiredDesign(ed.project!, f, ed.wiring);
    return {
      key: f.id + ':wiring',
      floor: f.id,
      prisms: [],
      ceilings: { scale: 1, list: [], doors: [] },
      arches: [],
      plates: [],
      doors: [],
      stairs: [],
      guards: [],
      furniture: [],
      solids: elementSolids(f, design, ed.wiring, view.value.symbolScale, ed.project!.settings.slabThickness),
      cables: spaceCables(f, design, ed.wiring, ed.routesOf(f, design)),
    };
  });
});
const offsets = computed(() => new Map(floors.value.map((f) => [f.id, floorOffset(ed.project!, f)])));

// ---- the scene
const scene = new THREE.Scene();
const building = new THREE.Group();
scene.add(building);
scene.add(new THREE.HemisphereLight(0xffffff, 0x6b7a80, 2));
/** Moves along with the camera, so that no side is ever dark. */
const lamp = new THREE.DirectionalLight(0xffffff, 1.6);
scene.add(lamp, lamp.target);

const materials = {
  wall: new THREE.MeshLambertMaterial({ color: '#b9c4c8' }),
  clearWall: new THREE.MeshLambertMaterial({ color: '#b9c4c8', transparent: true, opacity: 0.2, depthWrite: false }),
  slab: new THREE.MeshLambertMaterial({ color: '#66757b' }),
  column: new THREE.MeshLambertMaterial({ color: '#9aa7ac' }),
  beam: new THREE.MeshLambertMaterial({ color: '#8c9aa0' }),
  /** What is left of a wall that is in the way. */
  ghost: new THREE.MeshLambertMaterial({ color: '#b9c4c8', transparent: true, opacity: 0.07, depthWrite: false }),
  /** Only its front is drawn: from above, one looks through it into the room. */
  ceiling: new THREE.MeshLambertMaterial({ color: '#d3dadc' }),
  clearCeiling: new THREE.MeshLambertMaterial({ color: '#d3dadc', transparent: true, opacity: 0.2, depthWrite: false }),
  /** A lowered one is seen from above as well. */
  lowered: new THREE.MeshLambertMaterial({ color: '#d3dadc', side: THREE.DoubleSide }),
  clearLowered: new THREE.MeshLambertMaterial({ color: '#d3dadc', transparent: true, opacity: 0.2, depthWrite: false, side: THREE.DoubleSide }),
  solid: new THREE.MeshLambertMaterial(),
  glass: new THREE.MeshLambertMaterial({ transparent: true, opacity: 0.35, depthWrite: false }),
  /** Windows and doors have all their parts in one shape, with the colors in its points. */
  window: new THREE.MeshLambertMaterial({ vertexColors: true }),
  pane: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
};
/** Of size 1, for everything that only differs in size and place. */
const shapes = {
  box: new THREE.BoxGeometry(1, 1, 1),
  cylinder: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
  disc: new THREE.CylinderGeometry(0.5, 0.5, 1, 24).rotateZ(Math.PI / 2),
  tube: new THREE.CylinderGeometry(1, 1, 1, 8, 1, true),
  joint: new THREE.SphereGeometry(1, 8, 6),
};

const LAYER_OF_PRISM: Record<PrismKind, SpaceLayer | undefined> = { wall: 'walls', slab: undefined, column: 'structure', beam: 'structure' };
function prismGeometry({ outline, holes = [], from, to }: Prism) {
  const pathOf = (ring: Prism['outline']) => ring.map((p) => new THREE.Vector2(p.x, -p.y));
  const shape = new THREE.Shape(pathOf(outline));
  shape.holes.push(...holes.map((h) => new THREE.Path(pathOf(h))));
  return new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(0, from, 0);
}
function prismMesh(kind: PrismKind, list: Prism[], floor: string) {
  const group = new THREE.Group();
  for (const prism of list) {
    const mesh = new THREE.Mesh(prismGeometry(prism), materials[kind]);
    mesh.userData = { own: true, ...(prism.wall && { kind, wall: `${floor} ${prism.wall}` }) };
    group.add(mesh);
  }
  group.userData = { kind, layer: LAYER_OF_PRISM[kind] };
  return group;
}

/** The same surface seen from its other side. */
function turned(geometry: THREE.BufferGeometry) {
  const index = geometry.getIndex()!;
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i);
    index.setX(i, index.getX(i + 1));
    index.setX(i + 1, a);
  }
  const normal = geometry.getAttribute('normal');
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, -normal.getX(i), -normal.getY(i), -normal.getZ(i));
  return geometry;
}
/** A ceiling that is not lowered is drawn just under the slab, to not lie in the same plane, in meters. */
const UNDER = 0.002;
/** A place for the shapes of a group that is moved as a whole. */
const HERE = { x: 0, y: 0, z: 0 };
function ceilingMesh({ scale, list, doors }: Part['ceilings']) {
  const group = new THREE.Group();
  const on = { scale, at: HERE };
  const add = (geometry: THREE.BufferGeometry, lowered = true) => {
    const mesh = new THREE.Mesh(geometry, lowered ? materials.lowered : materials.ceiling);
    mesh.userData = { own: true, lowered };
    group.add(mesh);
  };
  const board = (regions: Region[], level: number, thickness: number) => {
    for (const { outline, holes } of regions) add(prismGeometry({ outline: outline.map((p) => toMeters(p, scale)), holes: holes.map((h) => h.map((p) => toMeters(p, scale))), from: level, to: level + thickness }));
  };
  for (const { level, thickness, regions, steps } of list) {
    if (thickness) board(regions, level, thickness);
    else if (regions.length) add(turned(groundSheet(on, regions, level)), false);
    for (const s of steps) add(sheet(on, s, [stepAt(s, scale)], 0));
  }
  // The slit around a door shows what it is.
  for (const { leaf, level, thickness } of doors) board(leaf, level, thickness);
  group.userData = { kind: 'ceiling', layer: 'ceilings' };
  return group;
}

function plateGeometry({ x, y, z, angle, outline, holes = [], from, to }: Omit<Plate, 'color'>) {
  const pathOf = (ring: Pt[]) => ring.map((p) => new THREE.Vector2(p.x, p.y));
  const shape = new THREE.Shape(pathOf(outline));
  shape.holes.push(...holes.map((h) => new THREE.Path(pathOf(h))));
  return new THREE.ExtrudeGeometry(shape, { depth: to - from, bevelEnabled: false }).translate(0, 0, from).rotateY(-angle).translate(x, z, y);
}
function plateMeshes(list: Plate[]) {
  return [list.filter((p) => !p.opacity), list.filter((p) => p.opacity)].flatMap((plates, i) => {
    if (!plates.length) return [];
    const parts = plates.map((p) => {
      const geometry = plateGeometry(p);
      const { r, g, b } = new THREE.Color(p.color);
      const color = p.opacity ? [r, g, b, p.opacity] : [r, g, b];
      return geometry.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: geometry.getAttribute('position').count }, () => color).flat(), color.length));
    });
    const mesh = new THREE.Mesh(mergeGeometries(parts), i ? materials.pane : materials.window);
    // Up to which triangle it is which opening.
    let to = 0;
    const ranges = parts.map((g, n) => ({ to: (to += g.getAttribute('position').count / 3), opening: plates[n].opening }));
    for (const g of parts) g.dispose();
    mesh.userData = { layer: 'openings', own: true, ranges };
    return [mesh];
  });
}

const slantGeometry = (pieces: Slant[]) => coloredGeometry(pieces.map((p) => ({ color: p.color, triangles: trianglesOf(p) })));
const pieceGeometry = (pieces: Piece[]) => coloredGeometry(pieces.map((p) => ({ color: p.color, opacity: p.opacity, triangles: trianglesIn(p) })));
/** One shape for all that is solid, and one for its glass. */
function furnitureMeshes({ id, pieces, wall }: Part['furniture'][number], floor: string) {
  return [pieces.filter((p) => !p.opacity), pieces.filter((p) => p.opacity)].flatMap((some, i) => {
    if (!some.length) return [];
    const mesh = new THREE.Mesh(pieceGeometry(some), i ? materials.pane : materials.window);
    mesh.userData = { layer: 'furniture', own: true, furniture: { floor, id }, wall };
    return [mesh];
  });
}
/** Either all pieces have an opacity, or it does not count. */
function coloredGeometry(pieces: Shade[]) {
  const at: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const clear = pieces.length > 0 && pieces.every((p) => p.opacity);
  const [u, v] = [new THREE.Vector3(), new THREE.Vector3()];
  for (const piece of pieces) {
    const { r, g, b } = new THREE.Color(piece.color);
    for (const corners of piece.triangles) {
      const [p, q, s] = corners.map(({ x, y, z }) => new THREE.Vector3(x, z, y));
      const n = u.subVectors(q, p).cross(v.subVectors(s, p)).normalize();
      for (const c of [p, q, s]) {
        at.push(c.x, c.y, c.z);
        normals.push(n.x, n.y, n.z);
        colors.push(r, g, b, ...(clear ? [piece.opacity!] : []));
      }
    }
  }
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(at, 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3))
    .setAttribute('color', new THREE.Float32BufferAttribute(colors, clear ? 4 : 3));
}
/** stair: its floor and id, for those that can be selected. */
function slantMesh(pieces: Slant[], stair?: { floor: string; id: string }) {
  const mesh = new THREE.Mesh(slantGeometry(pieces), materials.window);
  mesh.userData = { layer: 'structure', own: true, stair };
  return mesh;
}

/** A leaf of a door that can move. */
interface Leaf {
  opening: string;
  /** roll: up to here, as roller doors do. */
  move: LeafMove | { kind: 'roll'; top: number };
  mesh: THREE.Group;
}
function curtainOf(s: Solid, wall: string): { group: THREE.Group; leaf: Leaf } {
  const mesh = new THREE.Group();
  mesh.add(...solidMeshes([s]));
  const group = new THREE.Group();
  group.userData = { layer: 'openings', wall };
  group.add(mesh);
  return { group, leaf: { opening: s.opening!, move: { kind: 'roll', top: s.z + s.size[2] / 2 }, mesh } };
}
/** Each leaf in the place of its door, so that it only has to be turned or shifted there. */
function leavesOf({ opening, at, plates, moves }: DoorParts, wall?: string): { group: THREE.Group; leaf: Leaf }[] {
  return moves.flatMap((move, i) => {
    if (!move) return [];
    const mesh = new THREE.Group();
    mesh.add(...plateMeshes(plates.filter((p) => p.leaf === i).map((p) => ({ ...p, x: 0, y: 0, z: 0, angle: 0 }))));
    const group = new THREE.Group();
    group.position.set(at.x, at.z, at.y);
    group.rotation.y = -at.angle;
    group.userData = { layer: 'openings', wall };
    group.add(mesh);
    return [{ group, leaf: { opening, move, mesh } }];
  });
}
function pose({ move, mesh }: Leaf, open: number) {
  if (move.kind === 'roll') {
    mesh.scale.y = 1 - 0.96 * open;
    mesh.position.y = move.top * (1 - mesh.scale.y);
    return;
  }
  const { from, to, angle } = leafPose(move, open);
  const [sin, cos] = [Math.sin(angle), Math.cos(angle)];
  mesh.rotation.y = -angle;
  mesh.position.set(to.x - from.x * cos + from.y * sin, 0, to.y - from.x * sin - from.y * cos);
}

/** Many copies of one shape, each with its own place and color. */
function copies(shape: keyof typeof shapes, material: THREE.Material, layer: SpaceLayer, list: { matrix: THREE.Matrix4; color: string; opening?: string }[]) {
  const mesh = new THREE.InstancedMesh(shapes[shape], material, list.length);
  const color = new THREE.Color();
  list.forEach((x, i) => {
    mesh.setMatrixAt(i, x.matrix);
    mesh.setColorAt(i, color.set(x.color));
  });
  mesh.userData = { layer, openings: list.map((x) => x.opening) };
  return mesh;
}
/** The opening that a part belongs to. */
function openingOf({ object, instanceId, faceIndex }: THREE.Intersection): string | undefined {
  const { openings, ranges } = object.userData as { openings?: string[]; ranges?: { to: number; opening: string }[] };
  return ranges ? ranges.find((r) => faceIndex! < r.to)?.opening : openings?.[instanceId!];
}
function solidMeshes(solids: Solid[]) {
  const groups = new Map<string, Solid[]>();
  for (const s of solids) {
    const key = [s.layer, s.shape, !!s.glass].join();
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }
  const up = new THREE.Vector3(0, 1, 0);
  return [...groups.values()].map((list) =>
    copies(
      list[0].shape,
      list[0].glass ? materials.glass : materials.solid,
      list[0].layer,
      list.map((s) => ({
        color: s.color,
        opening: s.opening,
        matrix: new THREE.Matrix4().compose(new THREE.Vector3(s.x, s.z, s.y), new THREE.Quaternion().setFromAxisAngle(up, -s.angle), new THREE.Vector3(s.size[0], s.size[2], s.size[1])),
      })),
    ),
  );
}
function cableMeshes(cables: SpaceCable[]) {
  const tubes: { matrix: THREE.Matrix4; color: string }[] = [];
  const joints: typeof tubes = [];
  const up = new THREE.Vector3(0, 1, 0);
  for (const { path, radius, color } of cables) {
    const pts = path.map((p) => new THREE.Vector3(p.x, p.z, p.y));
    pts.forEach((p, i) => {
      joints.push({ color, matrix: new THREE.Matrix4().makeScale(radius, radius, radius).setPosition(p) });
      const way = i ? p.clone().sub(pts[i - 1]) : null;
      const length = way?.length() ?? 0;
      if (!way || length < 1e-6) return;
      const turn = new THREE.Quaternion().setFromUnitVectors(up, way.divideScalar(length));
      tubes.push({ color, matrix: new THREE.Matrix4().compose(p.clone().add(pts[i - 1]).multiplyScalar(0.5), turn, new THREE.Vector3(radius, length, radius)) });
    });
  }
  return [copies('tube', materials.solid, 'wires', tubes), copies('joint', materials.solid, 'wires', joints)];
}

// ---- wall faces and floors: pointing at one lights it up, a click selects it
interface Spot {
  type: 'face' | 'ground' | 'cover' | 'ceilingSide' | 'hatch' | 'opening' | 'stair' | 'furniture';
  floor: string;
  key: string;
}
const hover = shallowRef<Spot | null>(null);
/** Every piece of a wall, a floor or a ceiling on the floors that are shown. */
const faces = computed(() =>
  floors.value.map((f) => {
    const scale = effectiveScale(f);
    return { floor: f.id, scale, at: offsets.value.get(f.id)!, faces: ed.facesOf(f), list: ed.wallsShown(f), areas: ed.areasOf(f), grounds: ed.groundsShown(f), ceilings: ed.ceilingsOf(f).filter((c) => !c.shaft), covers: ed.coversShown(f), hatches: ed.hatchesOf(f), openings: openingSpots(f) };
  }),
);

/** A sheet just in front of a face, facing away from the wall. grow: makes it this much larger past the ends and the lower edge of the face, in meters. */
function sheet(on: { scale: number; at: { x: number; y: number; z: number } }, { a, b, normal }: Pick<Face, 'a' | 'b' | 'normal'>, panels: Panel[], lift: number, grow = { from: 0, to: 0, bottom: 0 }) {
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const end = length * on.scale;
  const grown = (along: number, up: number) => [along < 1e-6 ? along - grow.from : along > end - 1e-6 ? along + grow.to : along, up < 1e-6 ? up - grow.bottom : up];
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  const corner = (along: number, up: number) => [on.at.x + a.x * on.scale + dir.x * along + normal.x * lift, on.at.z + up, on.at.y + a.y * on.scale + dir.y * along + normal.y * lift];
  const points = panels.flatMap((p) => [[p.from, footOf(p)[0]], [p.to, footOf(p)[1]], [p.to, p.top], [p.from, p.top]].map(([along, up]) => corner(...(grown(along, up) as [number, number]))));
  const order = startsLeft({ a, b, normal }) ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
  return new THREE.BufferGeometry()
    .setAttribute('position', new THREE.Float32BufferAttribute(points.flat(), 3))
    .setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [normal.x, 0, normal.y]), 3))
    .setIndex(panels.flatMap((_, i) => order.map((n) => i * 4 + n)));
}

/** A step between two ceilings where it is, above the floor. */
const stepAt = (s: Upright, scale: number): Panel => ({ ...stepPanel(s, scale).panel, bottom: s.bottom, top: s.top });

type UvOf = (p: { x: number; y: number }) => [number, number];
/** Regions in a plane, in meters. down: with y down, as on the plan. */
function flatShape(regions: Region[], scale: number, down = false) {
  const pathOf = (ring: { x: number; y: number }[]) => ring.map((p) => new THREE.Vector2(p.x * scale, p.y * scale * (down ? -1 : 1)));
  return new THREE.ShapeGeometry(
    regions.map((r) => {
      const shape = new THREE.Shape(pathOf(r.outline));
      shape.holes.push(...r.holes.map((h) => new THREE.Path(pathOf(h))));
      return shape;
    }),
  );
}
/** A part of a wall face in its own plane, just in front of it. */
function wallSheet(on: { scale: number; at: { x: number; y: number; z: number } }, { a, b, normal }: Side, regions: Region[], lift: number, uvOf?: UvOf) {
  const geometry = flatShape(regions, on.scale);
  const at = geometry.getAttribute('position');
  const count = at.count;
  const points = Array.from({ length: count }, (_, i) => ({ x: at.getX(i), y: at.getY(i) }));
  if (uvOf) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((p) => uvOf({ x: p.x / on.scale, y: p.y / on.scale })), 2));
  const length = Math.hypot(b.x - a.x, b.y - a.y);
  const dir = { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points.flatMap((p) => [on.at.x + a.x * on.scale + dir.x * p.x + normal.x * lift, on.at.z + p.y, on.at.y + a.y * on.scale + dir.y * p.x + normal.y * lift]), 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(points.flatMap(() => [normal.x, 0, normal.y]), 3));
  const index = geometry.getIndex()!;
  // Seen from behind, it would run the other way round.
  if (!startsLeft({ a, b, normal })) for (let i = 0; i < index.count; i += 3) {
    const [p, q] = [index.getX(i + 1), index.getX(i + 2)];
    index.setX(i + 1, q).setX(i + 2, p);
  }
  return geometry;
}
/** The same for a floor, or a part of one: just above it. */
function groundSheet(on: { scale: number; at: { x: number; y: number; z: number } }, regions: Region[], lift: number, uvOf?: UvOf) {
  const geometry = flatShape(regions, on.scale, true).rotateX(-Math.PI / 2);
  const at = geometry.getAttribute('position');
  if (uvOf) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: at.count }, (_, i) => uvOf({ x: at.getX(i) / on.scale, y: at.getZ(i) / on.scale })).flat(), 2));
  return geometry.translate(on.at.x, on.at.z + lift, on.at.y);
}

// ---- colors and textures on the faces and floors
const coats = new THREE.Group();
scene.add(coats);
/** In front of the wall or floor, and behind the mark of a selected face, in meters. */
const COAT = 0.003;
type On = 'wall' | 'floor' | 'ceiling';
/** By color, or by texture and joints. Floors have their own: they are never see-through. ready: a picture is not drawn before it is there. */
const paints = new Map<string, { material: THREE.MeshLambertMaterial; ready: boolean; kind: On }>();
const loader = new THREE.ImageLoader();
/** By texture: those that are loaded, or on their way. */
const images = new Map<string, Promise<HTMLImageElement>>();
let gone = false;
/** The picture taken apart into its tiles, with joints between and half a joint around. */
function jointed(image: HTMLImageElement, width: number, { across, down, joint, jointColor }: TileSetup) {
  const gap = joint!;
  const [w, h] = [width + across * gap, (width * image.height) / image.width + down * gap];
  // As sharp as the picture, and enough for the joints to show.
  const scale = Math.min(Math.max(image.width / width, 3 / gap), Math.min(4096, renderer.value!.capabilities.maxTextureSize) / Math.max(w, h));
  const el = document.createElement('canvas');
  Object.assign(el, { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) });
  const g = el.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.fillStyle = jointColor ?? JOINT_COLOR;
  g.fillRect(0, 0, el.width, el.height);
  const [cw, ch] = [el.width / across, el.height / down];
  const [gx, gy] = [(gap * el.width) / w, (gap * el.height) / h];
  const [sw, sh] = [image.width / across, image.height / down];
  for (let i = 0; i < across; i++) for (let j = 0; j < down; j++) g.drawImage(image, i * sw, j * sh, sw, sh, i * cw + gx / 2, j * ch + gy / 2, cw - gx, ch - gy);
  return el;
}
function paintOf({ color, texture }: Look, kind: On) {
  const setup = texture && ed.project!.settings.tiles?.[texture.asset];
  const tiled = setup?.joint ? setup : null;
  const look = texture ? [texture.asset, ...(tiled ? [texture.width, tiled.across, tiled.down, tiled.joint, tiled.jointColor] : [])].join(' ') : color!;
  const key = `${kind} ${look}`;
  const known = paints.get(key);
  if (known) return known;
  const picture = texture && ed.textures.get(texture.asset);
  // Deleted for good: the wall is bare.
  if (texture && !picture) return null;
  const paint = { material: new THREE.MeshLambertMaterial(picture ? {} : { color }), ready: !picture, kind };
  paints.set(key, paint);
  if (picture) {
    const image = images.get(picture.id) ?? loader.loadAsync(`/uploads/${picture.file}`);
    images.set(picture.id, image);
    image.then(
      (img) => {
        // Not needed any more by now.
        if (gone || paints.get(key) !== paint) return;
        const map = new THREE.Texture(tiled ? jointed(img, texture!.width, tiled) : img);
        map.needsUpdate = true;
        map.colorSpace = THREE.SRGBColorSpace;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.anisotropy = renderer.value!.capabilities.getMaxAnisotropy();
        paint.material.map = map;
        paint.material.needsUpdate = true;
        paint.ready = true;
        dressCoats();
      },
      // The next change tries again.
      () => {
        images.delete(picture.id);
        if (paints.get(key) === paint) paints.delete(key);
      },
    );
  }
  return paint;
}
/** A texture as it is drawn: with its joints, and with its tiles when they are laid in shifted rows. */
function laidOut({ texture: t }: Look) {
  const picture = t && ed.textures.get(t.asset);
  if (!picture) return null;
  const ratio = picture.height / picture.width;
  const setup = ed.project!.settings.tiles?.[picture.id];
  const tile = setup && tileSize(t.width, ratio, setup);
  return { t, ...withJoints(t, ratio, setup), rows: t.pattern && tile && canCount(tile) ? { tile, setup } : null };
}
/** Of a floor, a flat ceiling or a wall. sheetOf: gives a part of it its place. */
function flatCoat(ground: Laid, laid: ReturnType<typeof laidOut>, sheetOf: (regions: Region[], uvOf?: UvOf) => THREE.BufferGeometry) {
  const { regions, frame } = ground;
  if (!laid) return sheetOf(regions);
  const { t, texture, ratio, rows } = laid;
  const part = (within: Region[], dx = 0, dy = 0) =>
    sheetOf(within, (p) => {
      const { x, y } = inFrame(frame, p);
      return texturePoint({ ...texture, x: texture.x + dx, y: texture.y + dy }, ratio, frame.length, frame.height, x, y);
    });
  if (!rows) return part(regions);
  const parts = [...tileGrid(t, rows.tile, frame.length, frame.height, rows.setup.joint).bands(reachOf(ground), rows.setup)].flatMap((band) => {
    const within = withinRect(ground, band);
    return within.length ? [part(within, band.dx, band.dy)] : [];
  });
  const whole = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return whole;
}
/** On a floor or a ceiling, this far above the floor. */
const groundCoat = (on: Parameters<typeof groundSheet>[0], ground: Laid, laid: ReturnType<typeof laidOut>, lift: number) => flatCoat(ground, laid, (regions, uvOf) => groundSheet(on, regions, lift, uvOf));
/** Of a step between ceilings. */
function faceCoat(on: Parameters<typeof sheet>[0], face: Side, panels: Panel[], laid: ReturnType<typeof laidOut>, length: number, height: number, grow?: Parameters<typeof sheet>[4]) {
  const parts = laid?.rows ? rowPanels(face, panels, laid.t, laid.texture, laid.rows.tile, laid.rows.setup, length, height) : panels.map((panel) => ({ panel, texture: laid?.texture }));
  const geometry = sheet(on, face, parts.map((p) => p.panel), COAT, grow);
  if (laid) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(parts.flatMap((p) => panelPoints(face, p.panel, p.texture!, laid.ratio, length, height)).flat(), 2));
  return geometry;
}
/**
 * A finish is a little in front of what it is on, so at the lower edge of a step two of them would leave a gap. That of the
 * step goes on down and around corners, and that of the flat part goes on to it.
 */
function edgesAt(steps: CeilingStep[], scale: number) {
  const near = (p: Pt, q: Pt) => Math.hypot(p.x - q.x, p.y - q.y) < 1;
  return new Map(
    steps.map((s) => {
      const turns = (p: Pt) => steps.some((t) => t !== s && Math.abs(t.normal.x * s.normal.x + t.normal.y * s.normal.y) < 0.99 && (near(t.a, p) || near(t.b, p)));
      const grow = { from: turns(s.a) ? COAT : 0, to: turns(s.b) ? COAT : 0, bottom: COAT };
      const length = Math.hypot(s.b.x - s.a.x, s.b.y - s.a.y);
      const past = (p: Pt, along: number, out: number): Pt => ({ x: p.x + (((s.b.x - s.a.x) / length) * along + s.normal.x * out) / scale, y: p.y + (((s.b.y - s.a.y) / length) * along + s.normal.y * out) / scale });
      const strip: Region = { outline: [past(s.a, -grow.from, 0), past(s.b, grow.to, 0), past(s.b, grow.to, COAT), past(s.a, -grow.from, COAT)], holes: [] };
      return [s.key, { grow, strip }];
    }),
  );
}
function coat() {
  for (const o of coats.children) (o as THREE.Mesh).geometry.dispose();
  coats.clear();
  const used = new Set<unknown>();
  const put = (geometry: THREE.BufferGeometry, paint: NonNullable<ReturnType<typeof paintOf>>, wall?: string) => {
    used.add(paint);
    const mesh = new THREE.Mesh(geometry, paint.material);
    mesh.userData = { paint, wall };
    coats.add(mesh);
  };
  for (const on of faces.value) {
    const f = floors.value.find((x) => x.id === on.floor)!;
    const finishes = ed.finishesOf(f);
    const flooring = ed.flooringOf(f);
    const looks = ed.ceilingLooksOf(f);
    for (const ground of on.grounds) {
      const finish = flooring.get(ground.area.key);
      const paint = finish && paintOf(finish, 'floor');
      if (paint && ground.regions.length) put(groundCoat(on, laidFor(ground, finish), laidOut(finish), COAT), paint);
    }
    for (const { leaf, level, color } of on.hatches) {
      const paint = color && paintOf({ color }, 'ceiling');
      if (paint) put(turned(groundSheet(on, leaf, level - COAT)), paint);
    }
    for (const { key, covered, level, steps } of on.covers) {
      const edges = edgesAt(steps, on.scale);
      const flat = looks.get(key);
      const paint = flat && paintOf(flat, 'ceiling');
      if (paint && covered.regions.length) put(turned(groundCoat(on, { ...laidFor(covered, flat), regions: [...covered.regions, ...[...edges.values()].map((x) => x.strip)] }, laidOut(flat), level - COAT)), paint);
      for (const s of steps) {
        const finish = s.own ?? flat;
        const paint = finish && paintOf(finish, 'ceiling');
        if (!paint) continue;
        const { panel, length, height } = stepPanel(s, on.scale);
        put(faceCoat({ ...on, at: { ...on.at, z: on.at.z + s.bottom } }, s, [panel], laidOut(finish), length, height, edges.get(s.key)!.grow), paint);
      }
    }
    for (const patch of on.list) {
      const finish = finishes.get(patch.key);
      const paint = finish && paintOf(finish, 'wall');
      if (!paint || !patch.regions.length) continue;
      put(flatCoat(laidFor(patch, finish), laidOut(finish), (regions, uvOf) => wallSheet(on, patch.face, regions, COAT, uvOf)), paint, `${on.floor} ${wallKey(patch.face.segs[0])}`);
    }
  }
  // Every other size or joint makes a new picture: the old ones go.
  for (const [key, paint] of paints) {
    if (used.has(paint)) continue;
    paint.material.map?.dispose();
    paint.material.dispose();
    paints.delete(key);
  }
  dressCoats();
}
/** See-through like the walls, so that cables behind them stay in sight. */
function dressCoats() {
  const shown = { floor: true, wall: view.value.walls, ceiling: view.value.ceilings };
  for (const o of coats.children) o.visible = !hidden.has(o.userData.wall) && o.userData.paint.ready && shown[o.userData.paint.kind as On];
  for (const { material, kind } of paints.values()) {
    const clear = seeThrough.value && kind !== 'floor';
    if (material.transparent !== clear) material.needsUpdate = true;
    Object.assign(material, { transparent: clear, opacity: clear ? 0.4 : 1, depthWrite: !clear });
  }
  redraw();
}

const ray = new THREE.Raycaster();
/** Points the ray to the pointer. */
function aim(e: { clientX: number; clientY: number }): Sight {
  const r = canvas.value!.getBoundingClientRect();
  ray.far = Infinity;
  ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), cameraOf());
  // What is left out in front is not there for the pointer either.
  ray.near = sliced ? cameraOf().near / ray.ray.direction.dot(cameraOf().getWorldDirection(new THREE.Vector3())) : 0;
  const { origin: o, direction: d } = ray.ray;
  return { eye: { x: o.x, y: o.z, z: o.y }, way: { x: d.x, y: d.z, z: d.y } };
}
/** What hides what is behind it. */
const solidParts = (openings: boolean): THREE.Object3D[] => [
  ...(earth.visible ? [earth] : []),
  ...[...drawn.values()].flatMap(({ group }) =>
    group.children.flatMap((o) => {
      if (!o.visible) return [];
      if (o.userData.kind === 'wall') return seeThrough.value ? [] : o.children.filter((mesh) => !hidden.has(mesh.userData.wall));
      return o.userData.kind === 'slab' || o.userData.layer === 'structure' || o.userData.layer === 'furniture' || o.userData.layer === 'ceilings' || (openings && o.userData.layer === 'openings') ? [o] : [];
    }),
  ),
];

// ---- walls in the way
/** The walls that are left out now, with their floor. */
let hidden = new Set<string>();
const isHidden = (floor: string, seg: Parameters<typeof wallKey>[0]) => hidden.has(`${floor} ${wallKey(seg)}`);
const cuts = computed(() => faces.value.map((on) => ({ floor: on.floor, at: on.at, walls: cutWalls(floors.value.find((f) => f.id === on.floor)!, on.faces) })));
/** The room in the middle of the view. While the view is turned it stays the same one, so that walls do not come and go. */
let room: { floor: string; key: string } | null = null;
const findRoom = () => findRoomFrom(cameraOf().position, cameraOf().getWorldDirection(new THREE.Vector3()));
function findRoomFrom(eye: THREE.Vector3, way: THREE.Vector3) {
  let nearest = Infinity;
  for (const { floor, at, scale, areas, grounds } of faces.value) for (const g of grounds) {
    const t = hitGround(g, { x: eye.x - at.x, y: eye.z - at.y, z: eye.y - at.z }, { x: way.x, y: way.z, z: way.y });
    if (t === null || t >= nearest) continue;
    const area = areaAt(areas, { x: (eye.x + way.x * t - at.x) / scale, y: (eye.z + way.z * t - at.y) / scale }) ?? g.area.areas[0];
    if (area) [room, nearest] = [{ floor, key: area.key }, t];
  }
}
/** What should be in sight: what is selected, or else that room. keep: the wall that it is on. */
function focusOf(towards: Pt3): { floor: string; points: Pt3[]; keep: string[] } | null {
  const chosen = work.selected.value;
  if (chosen) {
    const { spot } = chosen;
    const out = (Math.sign(towards.x * spot.normal.x + towards.y * spot.normal.y) || 1) * (spot.depth / 2 + 0.1);
    const mid = (spot.from + spot.to) / 2;
    return { floor: chosen.floor, points: [[mid, (spot.sill + spot.top) / 2], [spot.from, spot.sill + 0.1], [spot.to, spot.sill + 0.1], [spot.from, spot.top], [spot.to, spot.top]].map(([along, up]) => wallPoint(spot, along, up, out)), keep: [wallKey(spot.seg)] };
  }
  const face = ed.selectedFace;
  if (face && ed.floor) {
    const scale = effectiveScale(ed.floor);
    const point = (k: number, z: number) => ({ x: (face.a.x + (face.b.x - face.a.x) * k) * scale + face.normal.x * 0.1, y: (face.a.y + (face.b.y - face.a.y) * k) * scale + face.normal.y * 0.1, z });
    return { floor: ed.floor.id, points: [0.1, 0.5, 0.9].flatMap((k) => [point(k, 0.2), point(k, heightOf(face) - 0.1)]), keep: face.segs.map(wallKey) };
  }
  const at = (ed.selectedGround || ed.selectedArea) && ed.floor ? { floor: ed.floor.id, key: ed.selectedArea?.key } : room;
  const on = at && faces.value.find((f) => f.floor === at.floor);
  const area = ed.selectedGround ?? on?.areas.find((a) => a.key === at!.key);
  return on && area ? { floor: on.floor, points: roomPoints(area.outline, on.scale), keep: [] } : null;
}
function cutAway() {
  const next = new Set<string>();
  if (wallLook.value === 'front') {
    if (!turning) findRoom();
    const cam = cameraOf();
    const look = cam.getWorldDirection(new THREE.Vector3());
    const focus = focusOf({ x: -look.x, y: -look.z, z: -look.y });
    const from = focus && offsets.value.get(focus.floor);
    for (const { floor, at, walls } of cuts.value) {
      const eye: Eye = hasDepth() ? { at: { x: cam.position.x - at.x, y: cam.position.z - at.y, z: cam.position.y - at.z } } : { way: { x: look.x, y: look.z, z: look.y } };
      const points = from ? focus.points.map((p) => ({ x: p.x + from.x - at.x, y: p.y + from.y - at.y, z: p.z + from.z - at.z })) : [];
      for (const key of wallsInFront(walls, eye, points, new Set(focus?.floor === floor ? focus.keep : []))) next.add(`${floor} ${key}`);
    }
  }
  if (next.size === hidden.size && [...next].every((x) => hidden.has(x))) return;
  hidden = next;
  dress();
  dressCoats();
}
/** How far away that was, for faceAt. */
let hitAt = 0;
/** The face or floor under the pointer: the nearest one that points this way and that nothing solid is in front of. */
function faceAt(e: PointerEvent): Spot | null {
  if (!controls) return null;
  aim(e);
  const { origin: eye, direction: way } = ray.ray;
  let best: Spot | null = null;
  let nearest = Infinity;
  let opening: Spot | null = null;
  let there = Infinity;
  const seen = (t: number | null): t is number => t !== null && t >= ray.near && t < nearest;
  for (const { floor, scale, at, list, grounds, covers, hatches, openings } of faces.value) {
    const from = { x: eye.x - at.x, y: eye.z - at.y, z: eye.y - at.z };
    for (const ground of grounds) {
      const t = hitGround(ground, from, { x: way.x, y: way.z, z: way.y });
      if (seen(t)) [best, nearest] = [{ type: 'ground', floor, key: ground.area.key }, t];
    }
    const sight = { x: way.x, y: way.z, z: way.y };
    if (view.value.openings) for (const o of openings) {
      if (isHidden(floor, o.seg)) continue;
      const t = hitOpening(o, from, sight);
      if (t !== null && t >= ray.near && t < there) [opening, there] = [{ type: 'opening', floor, key: o.opening.id }, t];
    }
    if (view.value.ceilings) for (const { boxes, region, level, thickness } of hatches) {
      const t = hitCeiling({ level, thickness, drop: 1, laid: { regions: [region], frame: { scale } } }, from, sight);
      if (seen(t)) [best, nearest] = [{ type: 'hatch', floor, key: boxes[0] }, t];
    }
    if (view.value.ceilings) for (const c of covers) {
      const t = hitCeiling(c, from, sight);
      if (seen(t)) [best, nearest] = [{ type: 'cover', floor, key: c.key }, t];
      for (const s of c.steps) {
        const t = hitFace(s, [stepAt(s, scale)], scale, from, sight);
        if (seen(t)) [best, nearest] = [{ type: 'ceilingSide', floor, key: s.key }, t];
      }
    }
    if (view.value.walls) for (const patch of list) {
      const { key, face } = patch;
      if (isHidden(floor, face.segs[0])) continue;
      const t = hitPatch(patch, scale, from, sight);
      if (seen(t)) [best, nearest] = [{ type: 'face', floor, key }, t];
    }
  }
  const hits = ray.intersectObjects(solidParts(true), true);
  const first = hits.find((h) => !openingOf(h));
  // What sticks out of the wall, such as a door that is open, counts as well.
  const part = hits.find(openingOf);
  if (part && part.distance < there) {
    const key = openingOf(part)!;
    const on = faces.value.find((f) => f.openings.some((o) => o.opening.id === key));
    if (on) [opening, there] = [{ type: 'opening', floor: on.floor, key }, part.distance];
  }
  // Through a wall that one sees through, what is in it or behind it comes first.
  if (opening && (there < nearest || (seeThrough.value && best?.type === 'face')) && !(first && first.distance < there - 0.05)) return opening;
  const stair = first?.object.userData.stair as { floor: string; id: string } | undefined;
  if (stair && first!.distance < nearest) return { type: 'stair', floor: stair.floor, key: stair.id };
  const furniture = first?.object.userData.furniture as { floor: string; id: string } | undefined;
  if (furniture && first!.distance < nearest) return { type: 'furniture', floor: furniture.floor, key: furniture.id };
  // The wall that the face is on counts as well, and may be a hair in front of it.
  if (first && first.distance < nearest - 0.05) return null;
  hitAt = nearest;
  return best;
}

// ---- doors and windows: placing, moving and resizing
const work = useOpeningInSpace({ floors: () => floors.value, at: (id) => offsets.value.get(id)!, hidden: isHidden });
/** The one that was taken hold of: it moves once the pointer does. */
let held: { edge: Edge | null; from: Sight; x: number; y: number } | null = null;
const dragging = ref(false);
/** How far one can see from the pointer, up to the first solid thing that is not a wall. */
const reachAt = () => ray.intersectObjects(solidParts(false).filter((o) => o.userData.kind !== 'wall'), true)[0]?.distance ?? Infinity;
function hold(edge: Edge | null, e: PointerEvent) {
  if (e.button !== 0 || e.pointerType === 'touch' || ed.readOnly || !controls) return;
  held = { edge, from: aim(e), x: e.clientX, y: e.clientY };
  controls.enabled = false;
  canvas.value!.setPointerCapture(e.pointerId);
}
function drag(e: PointerEvent) {
  if (!held) return;
  if (!dragging.value) {
    if (Math.hypot(e.clientX - held.x, e.clientY - held.y) <= STILL) return;
    if (!work.start(held.from, held.edge)) return letGo();
    dragging.value = true;
    setHover(null);
  }
  work.move(aim(e), e.shiftKey);
}
/** keep: whether it stays where it was brought. */
function letGo(keep = false) {
  if (!held) return;
  held = null;
  dragging.value = false;
  if (controls) controls.enabled = true;
  if (keep) work.end();
  else work.cancel();
}

// ---- cutting finishes
const cut = useCutInSpace({
  at: (id) => offsets.value.get(id)!,
  pixel: (away) => (hasDepth() ? (2 * Math.tan((perspective.fov * Math.PI) / 360) * away) / size.h : (2 * reach) / parallel.zoom / size.h),
});
/** How far a point of a cut snaps, in plan units. */
const cutReach = ref(0);
const cutDrags = {
  floorCut: useSeparatorDrag({ kind: 'floorCut', reach: cutReach, more: () => [...columnsAsWalls(ed.design!.columns), ...asWalls(ed.design!.separators ?? [])] }),
  wallCut: useSeparatorDrag({ kind: 'wallCut', reach: cutReach, more: () => [] }),
  ceilingCut: useSeparatorDrag({ kind: 'ceilingCut', reach: cutReach, more: () => [...columnsAsWalls(ed.design!.columns), ...asWalls(ed.design!.ceilingSeparators ?? [])] }),
};
type CutPoints = keyof typeof cutDrags;
/** The cut that was clicked, or one of its points that was taken hold of. */
let cutHeld: { x: number; y: number; points: CutPoints | null; idx?: number; started: boolean } | null = null;
/** The cut under the pointer, of what is being cut. */
function cutUnder(e: { clientX: number; clientY: number }): string | null {
  const r = canvas.value!.getBoundingClientRect();
  const [x, y] = [e.clientX - r.left, e.clientY - r.top];
  let best: { id: string; off: number } | null = null;
  for (const c of overlay.value?.cuts ?? []) {
    if (c.draft) continue;
    const { d } = projectOnSegment({ x, y }, { x: c.x1, y: c.y1 }, { x: c.x2, y: c.y2 });
    if (d < 7 && (!best || d < best.off)) best = { id: c.id, off: d };
  }
  return best?.id ?? null;
}
const CUT_TYPE = { face: 'wallCut', ground: 'floorCut', cover: 'ceilingCut' } as const;
function selectCut(e: PointerEvent): boolean {
  const s = cut.on.value;
  const id = s && !cut.start.value && cutUnder(e);
  if (!s || !id) return false;
  ed.selectSurface({ type: CUT_TYPE[s.type], floor: s.floor, key: id });
  return true;
}
function keepCamera(e: PointerEvent) {
  flight = null;
  grabbed = null;
  pressed = null;
  if (!walking.value) controls!.enabled = false;
  canvas.value!.setPointerCapture(e.pointerId);
}
function holdCut(e: PointerEvent): boolean {
  if (!cut.active.value || !controls || e.button !== 0 || !e.isPrimary || spaceDown.value || e.ctrlKey || e.metaKey || !selectCut(e)) return false;
  cut.point(null);
  setHover(null);
  cutHeld = { x: e.clientX, y: e.clientY, points: null, started: false };
  keepCamera(e);
  return true;
}
function holdPoint(idx: number, e: PointerEvent) {
  const type = ed.selectedCut?.type;
  if (e.button !== 0 || !controls || !type || !cutDrags[type].start(idx, e)) return;
  cutHeld = { x: e.clientX, y: e.clientY, points: type, idx, started: false };
  keepCamera(e);
}
function dragCut(e: PointerEvent) {
  if (!cutHeld || (!cutHeld.started && Math.hypot(e.clientX - cutHeld.x, e.clientY - cutHeld.y) <= STILL)) return;
  cutHeld.started = true;
  if (!cutHeld.points) return;
  const p = cut.spotOn(aim(e));
  if (!p) return;
  cutReach.value = (10 * (hasDepth() ? (2 * Math.tan((perspective.fov * Math.PI) / 360) * p.away) / size.h : (2 * reach) / parallel.zoom / size.h)) / effectiveScale(ed.floor!);
  cutDrags[cutHeld.points].move({ x: p.x, y: p.y }, e);
}
function letCutGo() {
  if (!cutHeld) return;
  const { points } = cutHeld;
  cutHeld = null;
  if (controls && !walking.value) controls.enabled = true;
  if (points) {
    cutDrags[points].end();
    ed.endGesture();
  }
}
/** What is pointed at, when it can be cut and is not what is being cut already. */
function otherSurface(e: PointerEvent): Spot | null {
  if (cut.start.value) return null;
  // At the edge of a floor one aims at the wall, to start there.
  if (cut.startsHere(aim(e))) return null;
  const spot = faceAt(e);
  const s = cut.on.value;
  if (spot?.type === 'face' || spot?.type === 'ground' || spot?.type === 'cover') {
    const on = faces.value.find((f) => f.floor === spot.floor)!;
    if (spot.type === 'face' ? on.list.find((p) => p.key === spot.key)?.face.area?.shaft : spot.type === 'ground' && on.grounds.find((g) => g.area.key === spot.key)?.area.shaft) return null;
    if (!s || s.type !== spot.type || s.floor !== spot.floor) return spot;
    if (s.type === 'face') return on.list.find((p) => p.key === spot.key)?.face.key === s.key ? null : spot;
    if (s.type === 'cover') {
      const level = cut.levelOf(spot.floor, spot.key);
      if (level !== s.level) cut.on.value = { ...s, level };
    }
  }
  return null;
}
/** Whether a click here goes on with what is being cut. */
const isOnCut = (e: PointerEvent) => !!cut.on.value && (cut.on.value.type !== 'face' || !!cut.start.value || cut.isOnFace(aim(e)) || cut.startsHere(aim(e)));
const overCut = ref(false);
function pointCut(e: PointerEvent) {
  if (e.buttons) return setHover(null), cut.point(null);
  overCut.value = !cut.start.value && !!cutUnder(e);
  const other = overCut.value ? null : otherSurface(e);
  setHover(other);
  cut.point(overCut.value || other || !isOnCut(e) ? null : aim(e), e.shiftKey);
}
function clickCut(e: PointerEvent) {
  const other = otherSurface(e);
  if (!other) return isOnCut(e) ? cut.click(aim(e), e.shiftKey) : undefined;
  setHover(null);
  const point = ray.ray.at(hitAt, new THREE.Vector3());
  ed.selectSurface(other);
  startCut(other, point);
}
/** Begins with a surface, and turns to it. at: where it was clicked. */
function startCut(spot: Pick<Spot, 'type' | 'floor' | 'key'>, at?: THREE.Vector3) {
  const on = faces.value.find((f) => f.floor === spot.floor);
  if (!on) return;
  if (spot.type === 'face') {
    const face = on.list.find((p) => p.key === spot.key)?.face;
    if (!face || face.area?.shaft) return;
    cut.choose({ type: 'face', floor: spot.floor, key: face.key });
    if (!walking.value) void faceIt();
    return;
  }
  if (spot.type !== 'ground' && spot.type !== 'cover') return;
  const level = spot.type === 'cover' ? cut.levelOf(spot.floor, spot.key) : 0;
  cut.choose(spot.type === 'cover' ? { type: 'cover', floor: spot.floor, level } : { type: 'ground', floor: spot.floor });
  if (walking.value) return;
  const own = spot.type === 'cover' ? on.covers.find((c) => c.key === spot.key) : on.grounds.find((g) => g.area.key === spot.key)?.area;
  const shape = (at && cut.around(spot.floor, spot.type, { x: (at.x - on.at.x) / on.scale, y: (at.z - on.at.y) / on.scale })) ?? own;
  if (shape) void faceFlat(on, shape.outline, level, spot.type === 'cover');
}
/** Straight above a floor, or below a ceiling, with the top of the plan up. */
async function faceFlat({ at, scale }: { at: Pt3; scale: number }, outline: Pt[], level: number, below: boolean) {
  if (below) await leaveTop();
  if (!controls) return;
  const [xs, ys] = [outline.map((p) => p.x * scale), outline.map((p) => p.y * scale)];
  const [x1, x2, y1, y2] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  const target = new THREE.Vector3(at.x + (x1 + x2) / 2, at.z + level, at.y + (y1 + y2) / 2);
  goTo(target, new THREE.Vector3(0, below ? -1 : 1, below ? -2e-3 : 2e-3), { w: ((x2 - x1) / 2) * 1.2, h: ((y2 - y1) / 2) * 1.2 });
}
/** Nearest that the camera shows, as it is without slicing. */
let nearest = 0.1;
/** Whether the building is cut open, to see all of what is being cut at once. */
let sliced = false;
/** What it is open for. It stays so after cutting, to choose finishes for the pieces, until the view is turned. */
let openFor: { s: CutSurface; face: Face | null } | null = null;
function slice(cam: THREE.PerspectiveCamera | THREE.OrthographicCamera) {
  if (walking.value) openFor = null;
  else if (cut.on.value) openFor = { s: cut.on.value, face: cut.face.value?.face ?? null };
  const s = openFor?.s;
  const at = s && offsets.value.get(s.floor);
  let near = nearest;
  if (at && s?.type === 'face' && openFor?.face) {
    // Only what is close to the wall stays.
    const { a, normal } = openFor.face;
    const scale = effectiveScale(floors.value.find((f) => f.id === s.floor)!);
    const look = cam.getWorldDirection(new THREE.Vector3());
    if (-(look.x * normal.x + look.z * normal.y) > 0.9999) near = Math.max(near, (cam.position.x - at.x - a.x * scale) * normal.x + (cam.position.z - at.y - a.y * scale) * normal.y - 0.4);
  } else if (s && at && s.type !== 'face') {
    const up = cam.getWorldDirection(new THREE.Vector3()).y * (s.type === 'cover' ? 1 : -1);
    if (up > 0.9999) {
      const levels = faces.value.find((f) => f.floor === s.floor)?.ceilings.map((c) => c.level) ?? [];
      const plane = at.z + (s.type === 'cover' ? 0.05 : Math.min(2, ...levels) - 0.05);
      near = Math.max(near, (plane - cam.position.y) * (s.type === 'cover' ? 1 : -1));
    }
  }
  sliced = near !== nearest;
  if (!sliced && !flight && !cut.on.value) openFor = null;
  if (cam.near === near) return;
  cam.near = near;
  cam.updateProjectionMatrix();
}
/** A line on the screen, as far as it is in front of the camera. */
function lineOnScreen(a: THREE.Vector3, b: THREE.Vector3) {
  const cam = cameraOf();
  const [p, q] = [a, b].map((v) => v.clone().applyMatrix4(cam.matrixWorldInverse));
  const edge = -cam.near - 1e-3;
  if (p.z > edge && q.z > edge) return null;
  for (const [u, v] of [[p, q], [q, p]]) if (u.z > edge) u.lerp(v, (u.z - edge) / (u.z - v.z));
  const [s, t] = [p, q].map((v) => v.applyMatrix4(cam.projectionMatrix));
  return { x1: ((s.x + 1) / 2) * size.w, y1: ((1 - s.y) / 2) * size.h, x2: ((t.x + 1) / 2) * size.w, y2: ((1 - t.y) / 2) * size.h };
}
/** The cuts of what is being cut, and where the next one goes. */
function layOverCuts(): Overlay | null {
  const s = cut.on.value;
  const at = s && offsets.value.get(s.floor);
  const f = s && floors.value.find((x) => x.id === s.floor);
  if (!cut.active.value || !s || !at || !f) return null;
  const scale = effectiveScale(f);
  const next: Overlay & { cuts: NonNullable<Overlay['cuts']> } = { handles: [], lines: [], size: null, pivot: null, cuts: [], points: [] };
  const inSpace = (p: Pt3) => new THREE.Vector3(at.x + p.x, at.z + p.z, at.y + p.y);
  const text = (m: number) => lengthText(m, ed.prefs.units);
  const chosen = ed.selectedCut;
  const now = cut.draft.value;
  const measure = (a: THREE.Vector3, b: THREE.Vector3, m: number) => {
    const l = lineOnScreen(a, b);
    if (l) next.lines.push({ ...l, text: text(m) });
  };
  const on = s.type === 'face' ? cut.face.value : null;
  if (s.type === 'face' && !on) return null;
  const point = (p: Pt) => {
    if (!on) return inSpace({ x: p.x * scale, y: p.y * scale, z: s.type === 'cover' ? s.level - LIFT : LIFT });
    const { a, b, normal } = on.face;
    const t = p.x / Math.hypot(b.x - a.x, b.y - a.y);
    return inSpace({ x: (a.x + (b.x - a.x) * t) * scale + normal.x * LIFT, y: (a.y + (b.y - a.y) * t) * scale + normal.y * LIFT, z: p.y * scale });
  };
  /** On a wall: how far a point is from its left end and from the floor. */
  const place = (p: Pt) => {
    if (!on) return;
    const left = startsLeft(on.face) ? 0 : Math.hypot(on.face.b.x - on.face.a.x, on.face.b.y - on.face.a.y);
    if (Math.abs(p.x - left) * scale > 0.01) measure(point({ x: left, y: p.y }), point(p), Math.abs(p.x - left) * scale);
    if (p.y * scale > 0.01) measure(point({ x: p.x, y: 0 }), point(p), p.y * scale);
  };
  for (const c of (on ? on.lines : s.type === 'cover' ? f.design.ceilingCuts : f.design.floorCuts) ?? []) {
    const own = chosen?.line.id === c.id;
    c.points.slice(1).forEach((p, i) => {
      const l = lineOnScreen(point(c.points[i]), point(p));
      if (l) next.cuts.push({ id: c.id, ...l, chosen: own });
    });
  }
  if (chosen) cutDrags[chosen.type].handles.value.forEach((p, idx) => {
    const q = onScreen(point(p));
    if (q) next.points!.push({ idx, ...q });
    if (cutHeld?.started && cutHeld.idx === idx) place(p);
  });
  if (now) {
    if (now.from) measure(point(now.from), point(now.to), Math.hypot(now.to.x - now.from.x, now.to.y - now.from.y) * scale);
    else place(now.to);
    const q = onScreen(point(now.to));
    // Where a click lands: a short cross.
    if (q) next.cuts.push({ id: '', x1: q.x - 7, y1: q.y, x2: q.x + 7, y2: q.y, draft: true }, { id: '', x1: q.x, y1: q.y - 7, x2: q.x, y2: q.y + 7, draft: true });
  }
  return next;
}

/** Between two handles there is at least this much, in pixels. */
const ROOM = 34;
/** Handles and distances, brought in line with the camera whenever something is drawn. */
const overlay = shallowRef<Overlay | null>(null);
const axes = shallowRef<Axes | null>(null);
/** Where a point of the building is on the screen, in pixels. */
function onScreen(v: THREE.Vector3) {
  const p = v.clone().project(cameraOf());
  return p.z > -1 && p.z < 1 ? { x: ((p.x + 1) / 2) * size.w, y: ((1 - p.y) / 2) * size.h } : null;
}
function layOver() {
  const [right, up, towards] = [0, 1, 2].map((i) => new THREE.Vector3().setFromMatrixColumn(cameraOf().matrixWorld, i));
  axes.value = { right, up, towards };
  const pivot = turning ? onScreen(turning) : null;
  layOverOpening();
  if (pivot) overlay.value = { ...(overlay.value ?? { handles: [], lines: [], size: null }), pivot };
}
function layOverOpening() {
  if (cut.active.value) return void (overlay.value = layOverCuts());
  if (walking.value) return void (overlay.value = null);
  const now: Draft | null = work.draft.value ?? work.selected.value;
  const at = now && offsets.value.get(now.floor);
  if (!now || !at || !view.value.openings) return void (overlay.value &&= null);
  const { spot } = now;
  const cam = cameraOf();
  const look = cam.getWorldDirection(new THREE.Vector3());
  const middle = wallPoint(spot, (spot.from + spot.to) / 2, (spot.sill + spot.top) / 2);
  const towards = hasDepth() ? { x: cam.position.x - at.x - middle.x, y: cam.position.z - at.y - middle.y, z: cam.position.y - at.z - middle.z } : { x: -look.x, y: -look.z, z: -look.y };
  const facing = (towards.x * spot.normal.x + towards.y * spot.normal.y) / Math.hypot(towards.x, towards.y, towards.z);
  const out = (facing < 0 ? -1 : 1) * (spot.depth / 2 + liftOf(spot));
  const inSpace = (p: Pt3) => new THREE.Vector3(at.x + p.x, at.z + p.z, at.y + p.y);

  const point = (along: number, up: number) => inSpace(wallPoint(spot, along, up, out));
  const text = (m: number) => lengthText(m, ed.prefs.units);
  const next: Overlay = { handles: [], lines: [], size: null, pivot: null };
  if (work.draft.value) {
    const line = (a: THREE.Vector3, b: THREE.Vector3, m: number) => {
      const [p, q] = [onScreen(a), onScreen(b)];
      if (p && q) next.lines.push({ x1: p.x, y1: p.y, x2: q.x, y2: q.y, text: text(m) });
    };
    const level = (spot.sill + spot.top) / 2;
    for (const g of gapsBeside(spot)) line(point(g.from, level), point(g.to, level), g.to - g.from);
    if (spot.sill > 0.01) line(point((spot.from + spot.to) / 2, 0), point((spot.from + spot.to) / 2, spot.sill), spot.sill);
    const p = onScreen(point((spot.from + spot.to) / 2, level));
    if (p) next.size = { ...p, text: `${text(spot.to - spot.from)} × ${text(spot.top - spot.sill)}` };
  } else if (!ed.readOnly && !work.tool.value) {
    const [mid, level] = [(spot.from + spot.to) / 2, (spot.sill + spot.top) / 2];
    const edges: [Edge, THREE.Vector3][] = [['a', point(spot.from, level)], ['b', point(spot.to, level)]];
    // From above, heights cannot be told apart.
    if (Math.abs(facing) > 0.12) edges.push(['top', point(mid, spot.top)], ...(spot.opening.type === 'window' ? ([['bottom', point(mid, spot.sill)]] as [Edge, THREE.Vector3][]) : []));
    const parts = solidParts(false);
    /** From one end to the other, in pixels. */
    const across = (a: THREE.Vector3, b: THREE.Vector3) => {
      const [p, q] = [onScreen(a), onScreen(b)];
      return p && q ? Math.hypot(p.x - q.x, p.y - q.y) : 0;
    };
    const wide = across(point(spot.from, level), point(spot.to, level)) >= ROOM;
    const high = across(point(mid, spot.sill), point(mid, spot.top)) >= ROOM;
    for (const [edge, v] of edges) {
      const p = onScreen(v);
      // Far away they would leave nothing to move it by.
      if (!p || !(edge === 'a' || edge === 'b' ? wide : high)) continue;
      const away = hasDepth() ? v.distanceTo(cam.position) : 1000;
      ray.set(hasDepth() ? cam.position : v.clone().addScaledVector(look, -away), hasDepth() ? v.clone().sub(cam.position).normalize() : look);
      ray.near = 0;
      ray.far = away - 0.05;
      if (!ray.intersectObjects(parts, true).length) next.handles.push({ edge, ...p, cursor: 'move' });
    }
  }
  // Seen in the direction that they go in.
  const [a, b] = [onScreen(point(spot.from, spot.sill)), onScreen(point(spot.to, spot.sill))];
  const flat = !a || !b || Math.abs(a.x - b.x) >= Math.abs(a.y - b.y);
  for (const h of next.handles) h.cursor = h.edge === 'top' || h.edge === 'bottom' || !flat ? 'ns-resize' : 'ew-resize';
  overlay.value = next;
}

// ---- opening doors
/** The doors that somebody who walks is close to. */
const nearby = shallowRef(new Set<string>());
const rollers = computed(() => new Set(floors.value.flatMap((f) => f.design.openings.filter((o) => o.type === 'roller').map((o) => o.id))));
const isOpen = (id: string) => nearby.value.has(id) || (!rollers.value.has(id) && ed.isDoorOpen(id));
/** How far each door is open now, from 0 to 1. */
const opened = new Map<string, number>();
const SWING = 450;
const eased = (k: number) => k * k * (3 - 2 * k);
let swinging = 0;
let last = 0;
function poseLeaves() {
  for (const { leaves } of drawn.values()) for (const leaf of leaves) {
    if (!opened.has(leaf.opening)) opened.set(leaf.opening, Number(isOpen(leaf.opening)));
    pose(leaf, eased(opened.get(leaf.opening)!));
  }
}
/** Brings every door closer to where it should be, until all are there. */
function swing(now: number) {
  const by = last ? (now - last) / SWING : 0;
  last = now;
  let busy = false;
  for (const [id, open] of opened) {
    const to = Number(isOpen(id));
    if (open === to) continue;
    const next = to > open ? Math.min(to, open + by) : Math.max(to, open - by);
    opened.set(id, next);
    busy ||= next !== to;
  }
  poseLeaves();
  redraw();
  swinging = busy ? requestAnimationFrame(swing) : 0;
  if (!busy) last = 0;
}
function swingDoors() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const id of opened.keys()) opened.set(id, Number(isOpen(id)));
    poseLeaves();
    return redraw();
  }
  if (!swinging) swinging = requestAnimationFrame(swing);
}
const anyDoors = computed(() => floors.value.some((f) => f.design.openings.some((o) => o.type === 'door' && doorTypeOf(o, ed.doorTypes)?.opens !== 'passage')));

/** Around what is selected, as it is marked. */
let chosenBox: THREE.Box3 | null = null;
const marks = new THREE.Group();
scene.add(marks);
const markOf = (opacity: number) => new THREE.MeshBasicMaterial({ color: '#b4f02a', transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
/** The face itself stays in sight, to see what is chosen for it. */
const markMaterials = { rim: markOf(0.95), selected: markOf(0.3), hover: markOf(0.22) };
/** Width of the line around the selected face, in meters. */
const RIM = 0.04;
/** Just in front of the wall, in meters. */
const LIFT = 0.006;
/** How far something in front of an opening is from the wall, in meters: a leaf that slides there is thicker than trim. */
const liftOf = (o: OpeningSpot) => (o.opening.type === 'door' && doorTypeOf(o.opening, ed.doorTypes)?.opens === 'slide' ? 0.09 : 0.022);
function markOpening({ floor, spot }: Draft, filled: boolean, rim: boolean) {
  const at = offsets.value.get(floor);
  if (!at || !view.value.openings) return;
  const start = wallPoint(spot, spot.from, spot.sill);
  const [width, height] = [spot.to - spot.from, spot.top - spot.sill];
  const arch = { width, height, rise: spot.rise };
  const outline = underArch(arch, { x1: 0, x2: width, y1: 0, y2: height });
  const inner = underArch(arch, { x1: RIM, x2: width - RIM, y1: RIM, y2: height - RIM }, RIM);
  const lay = (material: THREE.Material, holes?: Pt[][]) => {
    for (const side of [1, -1]) {
      const from = side * (spot.depth / 2 + liftOf(spot));
      const mesh = new THREE.Mesh(plateGeometry({ x: at.x + start.x, y: at.y + start.y, z: at.z + start.z, angle: Math.atan2(spot.dir.y, spot.dir.x), outline, holes, from, to: from + 0.001 }), material);
      mesh.renderOrder = 1;
      marks.add(mesh);
    }
  };
  if (filled) lay(markMaterials.hover);
  if (rim && inner.length > 2) lay(markMaterials.rim, [inner]);
}
function mark() {
  for (const o of marks.children) (o as THREE.Mesh).geometry.dispose();
  marks.clear();
  if (work.draft.value) markOpening(work.draft.value, true, true);
  const add = (spot: Spot, selected: boolean) => {
    const on = faces.value.find((f) => f.floor === spot.floor);
    if (spot.type === 'opening') {
      const found = on?.openings.find((o) => o.opening.id === spot.key);
      if (found) markOpening({ floor: spot.floor, spot: found }, !selected, selected);
      return;
    }
    if (spot.type === 'stair') {
      const pieces = buildings.value.find((p) => p.floor === spot.floor)?.stairs.find((s) => s.id === spot.key)?.pieces;
      if (!on || !pieces || !view.value.structure) return;
      const mesh = new THREE.Mesh(slantGeometry(pieces), selected ? markMaterials.selected : markMaterials.hover);
      mesh.position.set(on.at.x, on.at.z, on.at.y);
      mesh.renderOrder = 1;
      marks.add(mesh);
      return;
    }
    if (spot.type === 'furniture') {
      const own = furnishings.value.find((p) => p.floor === spot.floor)?.furniture.find((x) => x.id === spot.key);
      if (!on || !own || !view.value.furniture || (own.wall && hidden.has(own.wall))) return;
      const mesh = new THREE.Mesh(pieceGeometry(own.pieces), selected ? markMaterials.selected : markMaterials.hover);
      mesh.position.set(on.at.x, on.at.z, on.at.y);
      mesh.renderOrder = 1;
      marks.add(mesh);
      return;
    }
    const ground = spot.type === 'ground' && on?.grounds.find((g) => g.area.key === spot.key);
    if (on && ground) {
      const lay = (regions: Region[], material: THREE.Material) => {
        const mesh = new THREE.Mesh(groundSheet(on, regions, LIFT), material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      if (!selected) return lay(ground.regions, markMaterials.hover);
      lay(rimOf(ground.regions, RIM / on.scale), markMaterials.rim);
      if (!ed.flooringOf(floors.value.find((x) => x.id === spot.floor)!).has(spot.key)) lay(ground.regions, markMaterials.selected);
      return;
    }
    const door = spot.type === 'hatch' && on?.hatches.find((h) => h.boxes.includes(spot.key));
    if (on && door) {
      if (!view.value.ceilings) return;
      const lay = (regions: Region[], material: THREE.Material) => {
        for (const up of [-LIFT, door.thickness + LIFT]) {
          const mesh = new THREE.Mesh(groundSheet(on, regions, door.level + up), material);
          mesh.renderOrder = 1;
          marks.add(mesh);
        }
      };
      if (!selected) return lay([door.region], markMaterials.hover);
      lay(rimOf([door.region], RIM / 2 / on.scale), markMaterials.rim);
      if (!door.color && !on.covers.find((c) => c.parts.includes(door.part))?.look) lay([door.region], markMaterials.selected);
      return;
    }
    const side = spot.type === 'ceilingSide' && on?.covers.flatMap((c) => c.steps).find((s) => s.key === spot.key);
    if (on && side) {
      if (!view.value.ceilings) return;
      const { panel, length, height } = stepPanel(side, on.scale);
      const lay = (panels: Panel[], material: THREE.Material) => {
        const mesh = new THREE.Mesh(sheet({ ...on, at: { ...on.at, z: on.at.z + side.bottom } }, side, panels, LIFT), material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      if (!selected) return lay([panel], markMaterials.hover);
      lay(rimPanels([panel], length, [{ from: 0, to: length, top: height }], RIM / 2), markMaterials.rim);
      if (!side.own && !on.covers.find((c) => c.steps.some((s) => s.key === side.key))?.look) lay([panel], markMaterials.selected);
      return;
    }
    const ceiling = spot.type === 'cover' && on?.covers.find((c) => c.key === spot.key);
    if (on && ceiling) {
      if (!view.value.ceilings) return;
      const put = (geometry: THREE.BufferGeometry, material: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.renderOrder = 1;
        marks.add(mesh);
      };
      // Below it, and above it when it is seen from there.
      const sides = ceiling.drop ? [LIFT, -ceiling.thickness - LIFT] : [LIFT];
      const all = (material: THREE.Material) => {
        for (const lift of sides) put(groundSheet(on, ceiling.laid.regions, ceiling.level - lift), material);
      };
      if (!selected) return all(markMaterials.hover);
      for (const lift of sides) put(groundSheet(on, rimOf(ceiling.laid.regions, RIM / on.scale), ceiling.level - lift), markMaterials.rim);
      if (!ceiling.look) all(markMaterials.selected);
      return;
    }
    const found = spot.type === 'face' && on?.list.find((x) => x.key === spot.key);
    if (!on || !found || !view.value.walls) return;
    const put = (regions: Region[], material: THREE.Material) => {
      const mesh = new THREE.Mesh(wallSheet(on, found.face, regions, LIFT), material);
      mesh.renderOrder = 1;
      marks.add(mesh);
    };
    if (!selected) return put(found.regions, markMaterials.hover);
    const f = floors.value.find((x) => x.id === spot.floor)!;
    put(rimOf(found.regions, RIM / on.scale), markMaterials.rim);
    if (!ed.finishesOf(f).has(spot.key)) put(found.regions, markMaterials.selected);
  };
  const chosen: Omit<Spot, 'floor'> | null = ed.selection?.type === 'opening' && !dragging.value
    ? { type: 'opening', key: ed.selection.id }
    : ed.selectedStair
    ? { type: 'stair', key: ed.selectedStair.stair.id }
    : ed.selectedFurniture
    ? { type: 'furniture', key: ed.selectedFurniture.id }
    : ed.selectedPatch
    ? { type: 'face', key: ed.selectedPatch.key }
    : ed.selectedHatch
      ? { type: 'hatch', key: ed.selectedHatch.boxes[0] }
      : ed.selectedCover
        ? { type: 'cover', key: ed.selectedCover.key }
        : ed.selectedSide
          ? { type: 'ceilingSide', key: ed.selectedSide.key }
          : ed.selectedGround && { type: 'ground', key: ed.selectedGround.key };
  const selected: Spot | null = chosen && ed.activeFloorId ? { ...chosen, floor: ed.activeFloorId } : null;
  if (selected) add(selected, true);
  chosenBox = marks.children.length && selected ? new THREE.Box3().setFromObject(marks) : null;
  if (hover.value && !(selected?.floor === hover.value.floor && selected.type === hover.value.type && selected.key === hover.value.key)) add(hover.value, false);
  redraw();
}
const setHover = (spot: Spot | null) => {
  if (spot?.floor !== hover.value?.floor || spot?.key !== hover.value?.key || spot?.type !== hover.value?.type) hover.value = spot;
};
/** Where the button went down: when it comes up elsewhere, the view was turned. */
let pressed: { id: number; x: number; y: number } | null = null;
/** What was selected before the last clicks, and when that was. */
const chosen: { time: number; x: number; y: number; was: { selection: typeof ed.selection; floor: string | null } } = { time: -Infinity, x: 0, y: 0, was: { selection: null, floor: null } };
const STILL = 5;
function onDown(e: PointerEvent) {
  if (holdCut(e)) return;
  // This is heard before the camera hears it.
  if (walking.value) {
    grabbed = { id: e.pointerId, x: e.clientX, y: e.clientY };
    pressed = e.button === 0 && e.isPrimary ? { ...grabbed } : null;
    canvas.value!.setPointerCapture(e.pointerId);
    return;
  }
  flight = null;
  if (controls && e.pointerType !== 'touch') {
    const top = camera.value === 'top';
    const slides = e.ctrlKey || e.metaKey || e.shiftKey;
    // Turning is done here, except by touch. With a key held down, "rotate" slides the view.
    controls.mouseButtons.LEFT = top ? THREE.MOUSE.PAN : slides && !spaceDown.value ? THREE.MOUSE.ROTATE : null;
    controls.mouseButtons.MIDDLE = top ? THREE.MOUSE.PAN : null;
    if (!top && (e.button === 1 || (e.button === 0 && (!slides || spaceDown.value)))) grabbed = { id: e.pointerId, x: e.clientX, y: e.clientY };
    else reachFor(e, 0.3);
    if (e.button === 1 || spaceDown.value) return;
  }
  if (!work.tool.value && ed.selection?.type === 'opening' && e.button === 0) {
    const at = faceAt(e);
    if (at?.type === 'opening' && at.key === ed.selection.id) {
      hold(null, e);
      if (held) grabbed = null;
    }
  }
  // A second finger makes it a gesture.
  pressed = e.button === 0 && e.isPrimary ? { id: e.pointerId, x: e.clientX, y: e.clientY } : null;
}
function onMove(e: PointerEvent) {
  if (pressed && Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) > STILL) pressed = null;
  if (held) return drag(e);
  if (cutHeld) return dragCut(e);
  if (grabbed?.id === e.pointerId) return turn(e);
  if (e.pointerType === 'touch') return;
  if (cut.active.value) return pointCut(e);
  if (!work.tool.value) return setHover(e.buttons ? null : faceAt(e));
  const sight = aim(e);
  work.point(e.buttons ? null : sight, reachAt());
}
function onUp(e: PointerEvent) {
  const moved = dragging.value || isTurning.value || !!cutHeld;
  stopTurning();
  letGo(true);
  letCutGo();
  if (!moved && pressed?.id === e.pointerId) {
    if (cut.active.value) clickCut(e);
    else if (work.tool.value) {
      const sight = aim(e);
      work.place(sight, reachAt());
    } else {
      // A second click goes there, and leaves what was selected as it was.
      if (e.timeStamp - chosen.time > 600 || Math.hypot(e.clientX - chosen.x, e.clientY - chosen.y) > 2 * STILL) chosen.was = { selection: ed.selection, floor: ed.activeFloorId };
      Object.assign(chosen, { time: e.timeStamp, x: e.clientX, y: e.clientY });
      ed.selectSurface(faceAt(e));
    }
  }
  pressed = null;
}
function onLeave() {
  stopTurning();
  letGo();
  letCutGo();
  cut.point(null);
  pressed = null;
  setHover(null);
  if (work.tool.value) work.point(null);
}

function dispose(root: THREE.Object3D) {
  root.traverse((o) => {
    if (o instanceof THREE.InstancedMesh) o.dispose();
    else if (o instanceof THREE.Mesh && o.userData.own) o.geometry.dispose();
  });
}
/** What is in the scene, with what it was made from: a floor that did not change is left alone. */
const drawn = new Map<string, { made: string; group: THREE.Group; leaves: Leaf[] }>();
function update() {
  const parts = [...buildings.value, ...furnishings.value, ...wirings.value];
  const keep = new Set(parts.map((p) => p.key));
  for (const [key, { group }] of drawn) {
    if (keep.has(key)) continue;
    building.remove(group);
    dispose(group);
    drawn.delete(key);
  }
  for (const part of parts) {
    const made = JSON.stringify([part.prisms, part.ceilings, part.solids, part.arches, part.plates, part.doors, part.stairs, part.guards, part.furniture, part.cables]);
    let known = drawn.get(part.key);
    if (known?.made !== made) {
      if (known) {
        building.remove(known.group);
        dispose(known.group);
      }
      const group = new THREE.Group();
      const walls = part.prisms.map((p) => prismMesh(p.kind, p.list, part.floor));
      for (const arch of part.arches) {
        const mesh = new THREE.Mesh(plateGeometry(arch), materials.wall);
        mesh.userData = { own: true, kind: 'wall', wall: `${part.floor} ${arch.wall}` };
        walls.find((g) => g.userData.kind === 'wall')!.add(mesh);
      }
      for (const o of [...walls, ...solidMeshes(part.solids.filter((s) => !s.opening))]) group.add(o);
      // Those in one wall together: they are left out along with it.
      const wallOf = new Map(floors.value.find((f) => f.id === part.floor)!.design.openings.map((o) => [o.id, `${part.floor} ${o.wall}:${o.seg}`]));
      const plates = [...part.plates, ...part.doors.flatMap((d) => d.plates.filter((p) => p.leaf === undefined))];
      const inWalls = new Map<string, { plates: Plate[]; solids: Solid[] }>();
      const inWall = (opening: string) => {
        const wall = wallOf.get(opening)!;
        if (!inWalls.has(wall)) inWalls.set(wall, { plates: [], solids: [] });
        return inWalls.get(wall)!;
      };
      for (const p of plates) inWall(p.opening!).plates.push(p);
      for (const s of part.solids) if (s.opening && !s.curtain) inWall(s.opening).solids.push(s);
      for (const [wall, own] of inWalls) {
        const g = new THREE.Group();
        g.userData = { layer: 'openings', wall };
        g.add(...plateMeshes(own.plates), ...solidMeshes(own.solids));
        group.add(g);
      }
      const leaves = [...part.doors.flatMap((d) => leavesOf(d, wallOf.get(d.opening))), ...part.solids.filter((s) => s.curtain).map((s) => curtainOf(s, wallOf.get(s.opening!)!))];
      if (leaves.length) group.add(...leaves.map((l) => l.group));
      for (const s of part.stairs) group.add(slantMesh(s.pieces, { floor: part.floor, id: s.id }));
      if (part.guards.length) group.add(slantMesh(part.guards));
      for (const x of part.furniture) for (const mesh of furnitureMeshes(x, part.floor)) group.add(mesh);
      if (part.ceilings.list.length) group.add(ceilingMesh(part.ceilings));
      if (part.cables.length) group.add(...cableMeshes(part.cables));
      building.add(group);
      drawn.set(part.key, (known = { made, group, leaves: leaves.map((l) => l.leaf) }));
    }
    const at = offsets.value.get(part.floor)!;
    known.group.position.set(at.x, at.z, at.y);
  }
  poseLeaves();
  dress();
}
/** Layers and see-through walls: nothing has to be built again for those. */
function dress() {
  for (const { group } of drawn.values()) {
    for (const o of group.children) {
      const { layer, kind, wall } = o.userData as { layer?: SpaceLayer; kind?: string; wall?: string };
      if (layer) o.visible = view.value[layer] && !(wall && hidden.has(wall));
      if (kind === 'ceiling') for (const mesh of o.children) (mesh as THREE.Mesh).material = mesh.userData.lowered ? (seeThrough.value ? materials.clearLowered : materials.lowered) : seeThrough.value ? materials.clearCeiling : materials.ceiling;
      if (kind === 'wall') for (const mesh of o.children) (mesh as THREE.Mesh).material = seeThrough.value ? materials.clearWall : hidden.has(mesh.userData.wall) ? materials.ghost : materials.wall;
    }
  }
  redraw();
}

// ---- cameras
/** From the middle of the building to the camera. From exactly above, there would be no telling which way is up. */
const FROM: Record<Exclude<Camera, 'walk'>, THREE.Vector3> = {
  perspective: new THREE.Vector3(0.6, 0.9, 1).normalize(),
  isometric: new THREE.Vector3(1, 1, 1).normalize(),
  top: new THREE.Vector3(0, 1, 1e-5).normalize(),
};
const ANGLE = 45;
const perspective = new THREE.PerspectiveCamera(ANGLE, 1, 0.1, 1000);
const parallel = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1000);
const hasDepth = () => camera.value === 'perspective' || walking.value;
const cameraOf = () => (hasDepth() ? perspective : parallel);
const size = { w: 0, h: 0 };
/** Half the height that a parallel view shows at zoom 1, in meters. */
let reach = 10;

const renderer = shallowRef<THREE.WebGLRenderer>();
let controls: OrbitControls | null = null;
let frame = 0;
/** Draws once, soon: nothing moves by itself, so there is no need to keep drawing. */
function redraw() {
  if (frame || !renderer.value) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    if (!size.w || !renderer.value) return;
    const cam = cameraOf();
    lamp.position.copy(cam.position);
    lamp.target.position.copy(controls!.target);
    cam.updateMatrixWorld();
    slice(cam);
    cutAway();
    renderer.value.render(scene, cam);
    layOver();
  });
}
function shapeCameras() {
  const aspect = size.w / size.h || 1;
  perspective.aspect = aspect;
  perspective.updateProjectionMatrix();
  Object.assign(parallel, { left: -reach * aspect, right: reach * aspect, top: reach, bottom: -reach });
  parallel.updateProjectionMatrix();
}
/** The middle and size of the building, as it was when all of it was shown last. */
let whole = new THREE.Sphere(new THREE.Vector3(), 5);
const HALF = (ANGLE * Math.PI) / 360;
/** Shows everything, from where the chosen camera looks. */
function fit() {
  if (!controls || walking.value) return;
  flight = null;
  room = null;
  const box = new THREE.Box3().setFromObject(building);
  const ball = box.isEmpty() ? new THREE.Sphere(new THREE.Vector3(), 5) : box.getBoundingSphere(new THREE.Sphere());
  const radius = Math.max(ball.radius, 1);
  whole = new THREE.Sphere(ball.center.clone(), radius);
  const narrow = Math.min(1, size.w / size.h || 1);
  const away = hasDepth() ? radius / Math.sin(Math.atan(Math.tan(HALF) * narrow)) : radius * 4;
  const cam = cameraOf();
  reach = radius / narrow;
  parallel.zoom = 1;
  cam.near = nearest = hasDepth() ? Math.max(radius / 200, 0.02) : -radius * 20;
  cam.far = radius * 40;
  shapeCameras();
  cam.position.copy(ball.center).addScaledVector(FROM[camera.value as keyof typeof FROM], away);
  controls.object = cam;
  controls.target.copy(ball.center);
  controls.maxDistance = radius * 15;
  controls.minZoom = 0.2;
  controls.maxZoom = 60;
  // Seen from above, it works like the plan: dragging moves it.
  controls.enableRotate = camera.value !== 'top';

  controls.touches.ONE = camera.value === 'top' ? THREE.TOUCH.PAN : THREE.TOUCH.ROTATE;
  controls.update();
  redraw();
}

// ---- turning the view
/** The pointer that turns the view, and where it was last. */
let grabbed: { id: number; x: number; y: number } | null = null;
/** What the view turns around, once it does. */
let turning: THREE.Vector3 | null = null;
const isTurning = ref(false);
const spaceDown = ref(false);
/** The first thing in sight at a point of the window. */
function seenAt(e: { clientX: number; clientY: number }): THREE.Vector3 | null {
  aim(e);
  return ray.intersectObjects(solidParts(true), true)[0]?.point ?? null;
}
/**
 * Brings what the camera turns and zooms around as far away as what is pointed at: then things follow the pointer when the
 * view slides, and zooming in goes on at an even pace. least: not closer than this, in meters.
 */
function reachFor(e: { clientX: number; clientY: number }, least: number) {
  if (!controls || camera.value !== 'perspective') return;
  const point = seenAt(e);
  const look = perspective.getWorldDirection(new THREE.Vector3());
  const away = point ? point.sub(perspective.position).dot(look) : controls.target.distanceTo(perspective.position);
  controls.target.copy(perspective.position).addScaledVector(look, Math.max(least, away));
}
/** What to turn around where nothing is pointed at. */
const middle = () => chosenBox?.getCenter(new THREE.Vector3()) ?? whole.center.clone();
/** What is in the middle of the screen. */
function inMiddle() {
  const r = canvas.value!.getBoundingClientRect();
  return seenAt({ clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }) ?? middle();
}
function turn(e: PointerEvent) {
  if (!grabbed || !controls) return;
  if (walking.value) return lookAround(e);
  if (!turning) {
    if (Math.hypot(e.clientX - grabbed.x, e.clientY - grabbed.y) <= STILL) return;
    turning = seenAt({ clientX: grabbed.x, clientY: grabbed.y }) ?? middle();
    isTurning.value = true;
    setHover(null);
    if (work.tool.value) work.point(null);
  }
  const step = (2 * Math.PI) / size.h;
  show(turnView(viewNow(), turning, -(e.clientX - grabbed.x) * step, -(e.clientY - grabbed.y) * step));
  Object.assign(grabbed, { x: e.clientX, y: e.clientY });
}
function stopTurning() {
  grabbed = null;
  isTurning.value = false;
  if (!turning) return;
  turning = null;
  redraw();
}
/** Dragging the cube across its width, in pixels, is half a turn. */
const CUBE = 96;
let cubeHeld = false;
async function grabCube() {
  cubeHeld = true;
  flight = null;
  setHover(null);
  if (work.tool.value) work.point(null);
  const above = camera.value === 'top';
  await leaveTop();
  if (!cubeHeld || !controls || walking.value) return;
  if (above) {
    // From above it goes on from above, with the front at the lower edge.
    const { position, target, zoom } = viewNow();
    const away = position.distanceTo(target);
    show({ position: target.clone().add(new THREE.Vector3(0, 1, 2e-3).setLength(away)), target, zoom });
    turning = target.clone();
  } else turning = inMiddle();
  isTurning.value = true;
}
function turnCube(x: number, y: number) {
  if (!cubeHeld || !turning || !controls || walking.value || camera.value === 'top') return;
  const step = Math.PI / CUBE;
  show(turnView(viewNow(), turning, -x * step, -y * step));
}
function dropCube() {
  cubeHeld = false;
  stopTurning();
}
const viewNow = (): View => ({ position: cameraOf().position.clone(), target: controls!.target.clone(), zoom: parallel.zoom });
function show({ position, target, zoom }: View) {
  cameraOf().position.copy(position);
  controls!.target.copy(target);
  if (parallel.zoom !== zoom) {
    parallel.zoom = zoom;
    parallel.updateProjectionMatrix();
  }
  controls!.update();
  redraw();
}

// ---- going to another view
let flight: { from: View; to: View; start: number; angle?: [from: number, to: number] } | null = null;
const FLIGHT = 380;
function fly(now: number) {
  if (!flight || !controls) return;
  const k = Math.min(1, Math.max(0, now - flight.start) / FLIGHT);
  const { from, to, angle } = flight;
  if (angle) widen(angle[0] + (angle[1] - angle[0]) * eased(k));
  if (k >= 1) flight = null;
  else requestAnimationFrame(fly);
  show(viewBetween(from, to, eased(k)));
}
/** Looks at a point from this direction. half: half of the width and height that have to fit. most: how far away the camera can be. */
function goTo(target: THREE.Vector3, from: THREE.Vector3, half: { w: number; h: number }, most = Infinity) {
  if (!controls) return;
  const high = Math.max(half.h, half.w / (size.w / size.h || 1));
  const away = hasDepth() ? Math.max(0.8, Math.min(most, high / Math.tan(HALF))) : whole.radius * 4;
  const to = { target, position: target.clone().addScaledVector(from.clone().normalize(), away), zoom: hasDepth() ? parallel.zoom : reach / high };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(to);
  const running = !!flight;
  flight = { from: viewNow(), to, start: performance.now() };
  if (!running) requestAnimationFrame(fly);
}
/** From above, there are no sides to look from. */
async function leaveTop() {
  if (camera.value !== 'top') return;
  camera.value = 'perspective';
  await nextTick();
}
async function lookFrom(side: SideId) {
  if (side === 'top' && camera.value === 'top') return;
  await leaveTop();
  if (!controls) return;
  // What is in the middle now stays there, as large as it is.
  const target = inMiddle();
  const away = hasDepth() ? target.distanceTo(perspective.position) * Math.tan(HALF) : reach / parallel.zoom;
  const from = new THREE.Vector3(...SIDES.find((s) => s.id === side)!.n);
  // Not quite straight up or down, so that the front stays at one edge.
  if (from.y) from.z = 2e-3;
  goTo(target, from, { w: 0, h: away });
}
/** Zooms to what is selected, or back to all of it. */
function zoomIn() {
  if (!controls || !chosenBox) return fit();
  const ball = chosenBox.getBoundingSphere(new THREE.Sphere());
  const now = viewNow();
  const size = Math.max(0.6, ball.radius) * 1.35;
  const there = now.target.distanceTo(ball.center) < 0.05 && (hasDepth() ? Math.abs(now.position.distanceTo(now.target) - size / Math.tan(HALF)) < 0.05 : Math.abs(now.zoom - reach / size) < 0.01);
  if (there) return fit();
  goTo(ball.center.clone(), now.position.sub(now.target), { w: size, h: size });
}
const canFace = computed(() => !!work.selected.value || !!ed.selectedFace);
/** Straight in front of the selected door, window or wall, on the side that one is on. */
async function faceIt() {
  if (!canFace.value) return;
  await leaveTop();
  if (!controls) return;
  const chosen = work.selected.value;
  const face = ed.selectedFace;
  const at = offsets.value.get(ed.activeFloorId!);
  if (!at || (!chosen && !face)) return;
  const inSpace = (p: Pt3) => new THREE.Vector3(at.x + p.x, at.z + p.z, at.y + p.y);
  let target: THREE.Vector3;
  let from: THREE.Vector3;
  let half: { w: number; h: number };
  let start = 0.15;
  if (chosen) {
    const { spot } = chosen;
    target = inSpace(wallPoint(spot, (spot.from + spot.to) / 2, (spot.sill + spot.top) / 2));
    const eye = hasDepth() ? perspective.position.clone().sub(target) : parallel.getWorldDirection(new THREE.Vector3()).negate();
    from = new THREE.Vector3(spot.normal.x, 0, spot.normal.y);
    if (eye.dot(from) < 0) from.negate();
    half = { w: (spot.to - spot.from) / 2, h: (spot.top - spot.sill) / 2 };
    start += spot.depth / 2 + liftOf(spot);
  } else {
    const scale = effectiveScale(ed.floor!);
    const { a, b, normal } = face!;
    const high = heightOf(face!);
    target = inSpace({ x: ((a.x + b.x) / 2) * scale, y: ((a.y + b.y) / 2) * scale, z: high / 2 });
    from = new THREE.Vector3(normal.x, 0, normal.y);
    half = { w: (Math.hypot(b.x - a.x, b.y - a.y) * scale) / 2, h: high / 2 };
  }
  // Not from behind what is in the way: that would hide it. Walls that make way do not count.
  ray.set(target.clone().addScaledVector(from, start), from);
  ray.near = 0;
  ray.far = Infinity;
  const parts = solidParts(true).filter((o) => wallLook.value === 'solid' || (o.userData.kind !== 'wall' && o.userData.layer !== 'openings'));
  const free = ray.intersectObjects(parts, true)[0]?.distance ?? Infinity;
  goTo(target, from, { w: half.w * 1.45, h: half.h * 1.45 }, cut.active.value && !walking.value ? Infinity : free + start - 0.25);
}

// ---- walking inside
/** Wider than from outside: rooms are small. */
const WIDE = 62;
const SPEED = { walk: 1.4, run: 3.5, glide: 3 };
const GROUND = 500;
/** What is around the house, for those who go out or look through a window. */
const earth = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#87947f' }));
/** With an opening where stairs go down from the ground floor. */
function digUp(gaps: Pt[][]) {
  const shape = new THREE.Shape().absarc(0, 0, GROUND, 0, Math.PI * 2);
  shape.holes.push(...gaps.map((ring) => new THREE.Path(ring.map((p) => new THREE.Vector2(p.x, -p.y)))));
  earth.geometry.dispose();
  earth.geometry = new THREE.ShapeGeometry(shape, 64).rotateX(-Math.PI / 2);
}
earth.position.y = -0.02;
earth.visible = false;
scene.add(earth);
const sky = new THREE.Color('#c9d9e0');
/** Where one stands, in meters as seen from the floor, and where one looks. z: higher or lower than the floor, on stairs; eyes: the same for what one sees, which moves evenly from step to step. */
let me: { floor: string; at: Pt; z: number; eyes: number; heading: number; pitch: number } | null = null;
/** Where to go back to. */
let outside: { camera: Camera; view: View; floor: string | null; /** Where one went in; null once one went to another floor. */ start: string | null } | null = null;
/** The floor that is shown again after that: no reason to look at all of it. */
let restored: string | null = null;
/** Has not gone anywhere yet, and may want to know how. */
const fresh = ref(true);
function worldOf(f: Floor): WalkWorld | null {
  const part = buildings.value.find((p) => p.floor === f.id);
  if (!part) return null;
  const scale = effectiveScale(f);
  // One can go out of the house where there is ground, not from higher up.
  const bounds = f.id === groundFloor(ed.project!)?.id ? null : footprint({ walls: f.design.walls }).map((ring) => ring.map((p) => toMeters(p, scale)));
  const furniture = view.value.furniture ? (f.design.furniture ?? []).flatMap((x) => furniturePrisms(x, ed.lookOfFurniture(x), scale, f.ceiling_height)) : [];
  return walkWorld([...part.prisms.filter((p) => p.kind === 'wall' || p.kind === 'column').flatMap((p) => p.list), ...furniture], openingSpots(f), part.doors, bounds);
}
/** The floors that one gets to by the stairs of the one where one is. */
const beside = computed(() => {
  const f = floors.value.find((x) => x.id === ed.spaceFloorId);
  const ways = f && ed.stairways.get(f.id);
  return { above: f && ways?.own.length ? floorAbove(ed.project!, f) : null, below: ways?.arriving[0]?.from ?? null };
});
const world = computed((): WalkWorld | null => {
  const f = walking.value ? floors.value.find((x) => x.id === ed.spaceFloorId) : undefined;
  const own = f && worldOf(f);
  if (!f || !own) return null;
  const { own: up, arriving: down } = ed.stairways.get(f.id) ?? { own: [], arriving: [] };
  if (!up.length && !down.length) return own;
  const o = offsets.value.get(f.id)!;
  const { above, below } = beside.value;
  const slab = ed.project!.settings.slabThickness ?? DEFAULT_SLAB;
  const ways: NonNullable<WalkWorld['stairs']> = { storeys: [], steps: [], barriers: [], climb: 0 };
  for (const g of [below, f, above]) {
    const at = g && offsets.value.get(g.id);
    const on: Storey | null = g && (g === f ? own : worldOf(g));
    if (!g || !at || !on) continue;
    const by = { x: at.x - o.x, y: at.y - o.y };
    const z = at.z - o.z;
    const move = (p: Pt) => ({ x: p.x + by.x, y: p.y + by.y });
    const scale = effectiveScale(g);
    ways.storeys.push({ ...(g === f ? own : shifted(on, by)), z, height: g.ceiling_height, gaps: gapRings(g).map((ring) => ring.map(move)) });
    for (const a of ed.stairways.get(g.id)?.arriving ?? []) ways.barriers.push(...gapBarriers(openEdges(a.opening, a.end, 0.02 / scale).map(([p, q]) => [move(toMeters(p, scale)), move(toMeters(q, scale))] as const), z, slab));
    // Those of the floor above go on to one that is not here.
    if (g === above) continue;
    for (const { shape } of ed.stairways.get(g.id)?.own ?? []) {
      const { steps: treads, barriers, climb } = stairWay(shape, z, by, g !== f || !!above);
      ways.steps.push(...treads);
      ways.barriers.push(...barriers);
      ways.climb = Math.max(ways.climb, climb);
    }
  }
  return { ...own, stairs: ways };
});
function widen(angle: number) {
  perspective.fov = angle;
  perspective.updateProjectionMatrix();
}
function viewInside({ floor, at, eyes, heading, pitch }: NonNullable<typeof me>): View {
  const f = floors.value.find((x) => x.id === floor)!;
  const o = offsets.value.get(floor)!;
  const position = new THREE.Vector3(o.x + at.x, o.z + eyes + Math.min(EYE, f.ceiling_height * 0.85), o.y + at.y);
  const way = wayOf(heading);
  return { position, target: position.clone().add(new THREE.Vector3(way.x * Math.cos(pitch), Math.sin(pitch), way.y * Math.cos(pitch))), zoom: 1 };
}
/** Shows what one sees from here, and opens the doors that are close. */
function stand() {
  if (!me || !world.value) return;
  const open = doorsNear(world.value, me.at, nearby.value);
  if (open.size !== nearby.value.size || [...open].some((id) => !nearby.value.has(id))) nearby.value = open;
  flight = null;
  if (perspective.fov !== WIDE) widen(WIDE);
  show({ ...viewInside(me), zoom: parallel.zoom });
}
/** In a room, or in the largest one of the floor. */
function startIn(floor: string, area?: Area): typeof me {
  const f = floors.value.find((x) => x.id === floor);
  if (!f || !world.value) return null;
  const scale = effectiveScale(f);
  const rooms = area ? [area] : [...ed.areasOf(f)].filter((a) => !a.shaft).sort((a, b) => b.size - a.size);
  for (const { at } of rooms) {
    const free = freeNear(world.value, toMeters(at, scale), 1.5);
    if (free) return { floor, at: free, z: 0, eyes: 0, heading: widestView(world.value, free), pitch: 0 };
  }
  // Without any room, somewhere beside the first wall.
  const wall = f.design.walls[0]?.points[0];
  const free = freeNear(world.value, wall ? toMeters(wall, scale) : { x: 0, y: 0 }, 5);
  return free && { floor, at: free, z: 0, eyes: 0, heading: widestView(world.value, free), pitch: 0 };
}
/** The area that a wall face is in, or the one at its middle when it is in several. */
function areaBefore(face: Face | null) {
  if (!face?.area || !ed.floor) return null;
  const off = 0.05 / effectiveScale(ed.floor);
  return areaAt(ed.areas, { x: (face.a.x + face.b.x) / 2 + face.normal.x * off, y: (face.a.y + face.b.y) / 2 + face.normal.y * off });
}
function goIn(was: Camera) {
  if (!controls) return;
  const cam = controls.object;
  const before: View = { position: cam.position.clone(), target: controls.target.clone(), zoom: parallel.zoom };
  outside = { camera: was, view: before, floor: ed.spaceFloorId, start: null };
  // The room in the middle, as long as nothing is selected.
  room = null;
  const way = cam.getWorldDirection(new THREE.Vector3());
  findRoomFrom(cam.position, way);
  const door = work.selected.value;
  const own = ed.selectedArea?.key ?? ed.selectedGround?.areas[0]?.key ?? areaBefore(ed.selectedFace)?.key;
  const seen = room as { floor: string; key: string } | null;
  if (door || own) {
    if (ed.activeFloorId) ed.spaceFloorId = ed.activeFloorId;
  } else if (seen && seen.floor !== ed.spaceFloorId) ed.setFloor(seen.floor);
  const floor = (outside.start = ed.spaceFloorId!);
  const f = floors.value.find((x) => x.id === floor);
  const areas = f ? ed.areasOf(f) : [];
  if (door && f && world.value) {
    const { spot } = door;
    const at = offsets.value.get(floor)!;
    const scale = effectiveScale(f);
    const sides = [1, -1].map((k) => {
      const n = { x: spot.normal.x * k, y: spot.normal.y * k };
      const p = wallPoint(spot, (spot.from + spot.to) / 2, 0, k * (spot.depth / 2 + 0.3));
      const facing = (cam.position.x - at.x - p.x) * n.x + (cam.position.z - at.y - p.y) * n.y > 0;
      return { n, best: Number(!!areaAt(areas, { x: p.x / scale, y: p.y / scale })) * 2 + Number(facing) };
    });
    const start = beforeDoor(world.value, spot.opening.id, sides.sort((a, b) => b.best - a.best).map((s) => s.n));
    me = start && { floor, ...start, z: 0, eyes: 0, pitch: 0 };
  } else me = null;
  const key = own ?? seen?.key;
  const area = areas.find((a) => a.key === key && !a.shaft);
  me ??= (area && startIn(floor, area)) ?? startIn(floor);
  if (!me) {
    camera.value = was;
    return;
  }
  // As far away as things look now, when all lines of sight were parallel.
  if (cam === parallel) before.position.sub(before.target).setLength(reach / parallel.zoom / Math.tan(HALF)).add(before.target);
  fresh.value = true;
  controls.object = perspective;
  controls.enabled = false;
  perspective.near = nearest = 0.04;
  perspective.far = Math.max(GROUND * 2, whole.radius * 40);
  scene.background = sky;
  earth.visible = offsets.value.get(floor)!.z > -0.01;
  setHover(null);
  // The keys are for walking now, not for choosing another camera.
  canvas.value!.focus({ preventScroll: true });
  nearby.value = doorsNear(world.value!, me.at, new Set());
  travel(before, viewInside(me), [ANGLE, WIDE]);
}
function travel(from: View, to: View, angle: [number, number]) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    flight = null;
    widen(angle[1]);
    return show(to);
  }
  const running = !!flight;
  flight = { from, to, angle, start: performance.now() };
  show(from);
  if (!running) requestAnimationFrame(fly);
}
function goOut() {
  if (!controls) return;
  const from = me && viewInside(me);
  me = null;
  glide = null;
  push = 0;
  steps.clear();
  nearby.value = new Set();
  controls.enabled = true;
  scene.background = null;
  earth.visible = false;
  widen(ANGLE);
  fit();
  const back = outside;
  outside = null;
  // Another floor shows another part of the building.
  if (!back || back.camera !== camera.value || back.start !== ed.spaceFloorId) return;
  if (back.floor !== ed.spaceFloorId) ed.spaceFloorId = restored = back.floor;
  if (from && hasDepth()) travel(from, back.view, [WIDE, ANGLE]);
  else show(back.view);
}
/** The same spot on another floor, or else the room that is closest to it. */
function changeFloor(id: string | null) {
  const [was, to] = [me && offsets.value.get(me.floor), id && offsets.value.get(id)];
  const f = floors.value.find((x) => x.id === id);
  if (!me || !to || !f || !world.value || me.floor === id) return;
  if (outside) outside.start = null;
  const scale = effectiveScale(f);
  const areas = ed.areasOf(f).filter((a) => !a.shaft);
  const at = was ? { x: me.at.x + was.x - to.x, y: me.at.y + was.y - to.y } : me.at;
  const near = freeNear(world.value, at, 0.6);
  const free = near && areaAt(areas, { x: near.x / scale, y: near.y / scale }) ? near : null;
  const off = (a: Area) => Math.hypot(a.at.x * scale - at.x, a.at.y * scale - at.y);
  const closest = [...areas].sort((a, b) => off(a) - off(b))[0];
  const next = free ? { ...me, floor: f.id, at: free, z: 0, eyes: 0 } : startIn(f.id, closest);
  if (!next) {
    camera.value = 'perspective';
    return;
  }
  me = next;
  glide = null;
  earth.visible = to.z > -0.01;
  nearby.value = new Set();
  stand();
}
function lookAround(e: PointerEvent) {
  if (!grabbed || !me) return;
  if (!isTurning.value) {
    if (Math.hypot(e.clientX - grabbed.x, e.clientY - grabbed.y) <= STILL) return;
    isTurning.value = true;
    setHover(null);
    if (work.tool.value) work.point(null);
  }
  // What was taken hold of stays under the pointer.
  const step = (WIDE * Math.PI) / 180 / size.h;
  me.heading -= (e.clientX - grabbed.x) * step;
  me.pitch = Math.max(-1.45, Math.min(1.45, me.pitch + (e.clientY - grabbed.y) * step));
  Object.assign(grabbed, { x: e.clientX, y: e.clientY });
  stand();
}
/** By where they are on the keyboard: other layouts have other letters there. */
const STEPS: Record<string, [ahead: number, right: number]> = { KeyW: [1, 0], ArrowUp: [1, 0], KeyS: [-1, 0], ArrowDown: [-1, 0], KeyA: [0, -1], ArrowLeft: [0, -1], KeyD: [0, 1], ArrowRight: [0, 1] };
/** The keys that are held down. */
const steps = new Set<string>();
let hurry = false;
/** Where one is going after a double click. */
let glide: Pt | null = null;
/** How far the wheel still brings one, ahead. */
let push = 0;
let stepping = 0;
let stepped = 0;
/** Up or down the stairs one comes to another floor: from here on, that is where one is. */
function arrive() {
  const w = world.value;
  if (!me || !w?.stairs) return;
  const { above, below } = beside.value;
  const to = [above, below].find((f) => f && Math.abs(offsets.value.get(f.id)!.z - offsets.value.get(me!.floor)!.z - me!.z) < 1e-3);
  if (!to || Math.abs(me.z) < 1e-3) return;
  const [was, now] = [offsets.value.get(me.floor)!, offsets.value.get(to.id)!];
  me = { ...me, floor: to.id, at: { x: me.at.x + was.x - now.x, y: me.at.y + was.y - now.y }, z: 0, eyes: me.eyes + was.z - now.z };
  if (glide) glide = { x: glide.x + was.x - now.x, y: glide.y + was.y - now.y };
  if (outside) outside.start = null;
  earth.visible = now.z > -0.01;
  nearby.value = new Set();
  ed.setFloor(to.id);
}
/** Goes on for this long, in seconds. False when there is nowhere to go. */
function advance(time: number): boolean {
  if (!me) return false;
  const going = stepOn(time);
  arrive();
  const off = me.z - me.eyes;
  if (Math.abs(off) < 0.002) me.eyes = me.z;
  else me.eyes += off * Math.min(1, time * 9);
  return going || me.eyes !== me.z;
}
function stepOn(time: number): boolean {
  if (!me || !world.value) return false;
  const way = wayOf(me.heading);
  const [ahead, right] = [...steps].reduce(([a, r], code) => [a + STEPS[code][0], r + STEPS[code][1]], [0, 0]);
  let by: Pt;
  if (ahead || right) {
    [glide, push] = [null, 0];
    const far = ((hurry ? SPEED.run : SPEED.walk) * time) / Math.hypot(ahead, right);
    by = { x: (way.x * ahead - way.y * right) * far, y: (way.y * ahead + way.x * right) * far };
  } else if (glide) {
    const left = { x: glide.x - me.at.x, y: glide.y - me.at.y };
    const far = Math.hypot(left.x, left.y);
    if (far < 0.01) return !!(glide = null);
    const k = Math.min(1, (SPEED.glide * time) / far);
    by = { x: left.x * k, y: left.y * k };
  } else if (push) {
    const far = Math.sign(push) * Math.min(Math.abs(push), SPEED.glide * time);
    push -= far;
    by = { x: way.x * far, y: way.y * far };
  } else return false;
  const { z, ...at } = walkBy(world.value, { ...me.at, z: me.z }, by);
  // Something is in the way.
  if (glide && Math.hypot(at.x - me.at.x, at.y - me.at.y) < Math.hypot(by.x, by.y) * 0.3) glide = null;
  me.at = at;
  me.z = z;
  return true;
}
function walkOn(now: number) {
  const going = advance(Math.min(0.1, Math.max(0, now - stepped) / 1000));
  stepped = now;
  if (going) stand();
  stepping = going ? requestAnimationFrame(walkOn) : 0;
}
function setOff() {
  fresh.value = false;
  setHover(null);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches && (glide || push)) {
    while (advance(0.02));
    return stand();
  }
  if (stepping) return;
  stepped = performance.now();
  stepping = requestAnimationFrame(walkOn);
}
const hasStairs = computed(() => ed.project!.floors.some((f) => f.design.stairs?.length));
const levels = computed(() => ed.project!.floors.filter((f) => f.design.walls.length).map((f) => ({ value: f.id, label: f.name })));
async function toFloor(id: string | null) {
  if (id) ed.setFloor(id);
  // Once the list is closed.
  await nextTick();
  canvas.value?.focus({ preventScroll: true });
}
/** Goes to the spot on the floor that was clicked twice, as far as the way there is free. */
function onDouble(e: MouseEvent) {
  if (!walking.value || !me || work.tool.value || cut.active.value) return;
  const at = offsets.value.get(me.floor)!;
  const point = seenAt(e);
  if (!point || !world.value) return;
  // The floor, or a step.
  const high = point.y - at.z;
  const level = levelAt(world.value, { x: point.x - at.x, y: point.z - at.y }, high);
  if (level === null || Math.abs(level - high) > 0.05) return;
  const { selection, floor } = chosen.was;
  if (floor === ed.activeFloorId) ed.selection = selection;
  glide = { x: point.x - at.x, y: point.z - at.y };
  setOff();
}

function onWheel(e: WheelEvent) {
  if (walking.value) {
    e.preventDefault();
    push = Math.max(-2, Math.min(2, push - Math.sign(e.deltaY) * Math.min(0.5, Math.abs(e.deltaY) / 200)));
    glide = null;
    return setOff();
  }
  flight = null;
  // One gets through a wall, too: it is not approached ever more slowly.
  if (!held) reachFor(e, 1.5);
}
function onKeyUp(e: KeyboardEvent) {
  if (e.code === 'Space') spaceDown.value = false;
  steps.delete(e.code);
  hurry = e.shiftKey;
}
function onBlur() {
  spaceDown.value = false;
  steps.clear();
}
function onKeyDown(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  if (e.code === 'Space' && !t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable], dialog')) {
    // Reached with Tab, a button is pressed with it.
    if (t.closest('button, a, input, [role=button]')?.matches(':focus-visible')) return;
    spaceDown.value = true;
    return e.preventDefault();
  }
  if (e.altKey || t.closest('input:not([type=radio]), textarea, [role=combobox], [contenteditable], dialog')) return;
  const key = e.key.toLowerCase();
  if (cutHeld) {
    if (key === 'escape') letCutGo();
    return;
  }
  if (held) {
    if (key === 'escape') letGo();
    return;
  }
  if (e.ctrlKey || e.metaKey) {
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) ed.redo();
    else ed.undo();
    return;
  }
  hurry = e.shiftKey;
  if (cut.active.value) {
    if (key === 'escape' && cut.stop()) return;
  }
  if (walking.value) {
    // Arrows choose between options where those have the focus.
    if (STEPS[e.code] && !(e.code.startsWith('Arrow') && t.closest('input, [role=tab], [role=separator]'))) {
      e.preventDefault();
      steps.add(e.code);
      return setOff();
    }
    if (e.code === 'KeyG' || (key === 'escape' && ed.tool === 'select')) return void (camera.value = outside?.camera ?? 'perspective');
    if (key === 'f' || key === 'l') return;
  } else if (e.code === 'KeyG' && !empty.value) return void (camera.value = 'walk');
  if (key === 'escape') ed.tool === 'select' ? ed.selectSurface(null) : ed.setTool('select');
  else if (key === 'delete' || key === 'backspace') {
    if (ed.selection?.type === 'opening' || ed.selection?.type === 'stair' || ed.selection?.type === 'furniture' || ed.selectedCut) ed.removeSelection();
  } else if (key === 'f') zoomIn();
  else if (key === 'l') faceIt();
  else if (key === 'v' || (key === 'c' && ed.mode !== 'wiring' && ed.mode !== 'furniture')) ed.setTool(KEYS[key]);
  else if (ed.mode === 'plan' && KEYS[key]) ed.setTool(KEYS[key]);
}
/** The tools that work here, with the same keys as on the plan. */
const KEYS: Record<string, Tool> = { v: 'select', d: 'door', n: 'window', o: 'roller', c: 'cut' };
const TOOL_NAME = { door: 'a door', window: 'a window', roller: 'a roller door' };

const cutHint = computed(() => {
  const s = cut.on.value;
  if (!s) return 'Click the wall, floor or ceiling that you want to cut · Esc when done';
  return cut.start.value ? `Click to add a bend · click ${s.type === 'face' ? 'an edge' : 'a wall'} or another cut to finish · Esc to stop` : 'Click where the cut starts · click a cut to change it · Shift to place it freely · Esc when done';
});

let observer: ResizeObserver | null = null;
onMounted(() => {
  try {
    renderer.value = new THREE.WebGLRenderer({ canvas: canvas.value!, antialias: true, alpha: true });
  } catch {
    failed.value = true;
    return;
  }
  controls = new OrbitControls(cameraOf(), canvas.value!);
  controls.zoomToCursor = true;
  controls.addEventListener('change', redraw);
  canvas.value!.addEventListener('webglcontextrestored', redraw);
  watch([buildings, furnishings, wirings, offsets], update, { immediate: true });
  watch(() => {
    const ground = groundFloor(ed.project!);
    return ground ? gapRings(ground) : [];
  }, (now, was) => JSON.stringify(now) !== JSON.stringify(was) && digUp(now), { immediate: true });
  watch([() => ({ ...view.value }), wallLook], () => (dress(), dressCoats()));
  const finishes = () => JSON.stringify(floors.value.map((f) => [f.design.finishes, f.design.flooring, f.design.ceilings, f.design.ceilingLooks, f.design.ceilingSides]));
  watch([faces, finishes, () => ed.textures, () => JSON.stringify(ed.project?.settings.tiles)], coat, { immediate: true });
  watch([faces, finishes, hover, () => ed.selectedPatch, () => ed.selectedGround, () => ed.selectedCover, () => ed.selectedSide, () => ed.selectedHatch, () => view.value.walls, () => view.value.ceilings, () => view.value.openings, () => view.value.structure, () => view.value.furniture, furnishings, () => ed.selectedStair, () => ed.selection, work.draft, dragging, () => ed.doorTypes], mark, { immediate: true });
  watch(work.tool, () => (work.point(null), setHover(null), redraw()));
  watch(cut.active, (on) => {
    setHover(null);
    if (!on) {
      if (ed.selectedCut) ed.selectSurface(null);
      cut.choose(null);
      overCut.value = false;
      return redraw();
    }
    const spot = ed.selectedPatch ? { type: 'face' as const, key: ed.selectedPatch.key } : ed.selectedGround ? { type: 'ground' as const, key: ed.selectedGround.key } : ed.selectedCover && { type: 'cover' as const, key: ed.selectedCover.key };
    if (spot && ed.activeFloorId) startCut({ ...spot, floor: ed.activeFloorId });
    redraw();
  });
  watch([cut.on, cut.draft, cut.start, cut.face, () => ed.selectedCut, () => JSON.stringify([ed.design?.floorCuts, ed.design?.ceilingCuts, ed.design?.wallCuts])], redraw);
  // The face is gone, or another storey is worked on.
  watch([cut.face, () => ed.activeFloorId, floors], () => {
    const s = cut.on.value;
    if (s && ((s.type === 'face' && !cut.face.value) || !floors.value.some((f) => f.id === s.floor))) cut.choose(null);
  });
  watch([() => ed.doorsOpen, () => floors.value.map((f) => f.design.openings.map((o) => isOpen(o.id)).join()).join()], swingDoors);
  watch(
    [camera, scope, () => ed.spaceFloorId],
    ([now, , floor], [was]) => {
      if (now === was && floor === restored) return void (restored = null);
      if (now === was) return walking.value ? changeFloor(floor) : fit();
      restored = null;
      if (now === 'walk') goIn(was);
      else if (was === 'walk') goOut();
      else fit();
    },
    { flush: 'post' },
  );
  // Walls may have come where one stands.
  watch(world, (on) => {
    if (!on || !me || me.floor !== ed.spaceFloorId) return;
    let at = freeNear(on, me.at, me.z ? 0.3 : 3, me.z);
    if (!at && me.z) {
      // The stairs were changed under one's feet.
      at = freeNear(on, me.at, 3);
      if (at) me.z = me.eyes = 0;
    }
    me.at = at ?? me.at;
    if (!flight) stand();
  }, { flush: 'post' });
  observer = new ResizeObserver(([entry]) => {
    const { width, height } = entry.contentRect;
    if (!width || !height) return;
    const first = !size.w;
    Object.assign(size, { w: width, h: height });
    renderer.value!.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.value!.setSize(width, height, false);
    if (first) return fit();
    shapeCameras();
    redraw();
  });
  observer.observe(canvas.value!.parentElement!);
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
});
onBeforeUnmount(() => {
  gone = true;
  observer?.disconnect();
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  window.removeEventListener('blur', onBlur);
  flight = null;
  cancelAnimationFrame(frame);
  cancelAnimationFrame(swinging);
  cancelAnimationFrame(stepping);
  earth.geometry.dispose();
  earth.material.dispose();
  controls?.dispose();
  for (const { group } of drawn.values()) dispose(group);
  drawn.clear();
  Object.values(shapes).forEach((s) => s.dispose());
  for (const o of marks.children) (o as THREE.Mesh).geometry.dispose();
  for (const o of coats.children) (o as THREE.Mesh).geometry.dispose();
  for (const { material } of paints.values()) {
    material.map?.dispose();
    material.dispose();
  }
  Object.values(markMaterials).forEach((m) => m.dispose());
  Object.values(materials).forEach((m) => m.dispose());
  renderer.value?.dispose();
  // Browsers allow only a few of these at a time, and are slow to clean up.
  renderer.value?.forceContextLoss();
  renderer.value = undefined;
});
</script>

<template>
  <main class="drawing" aria-label="3D view">
    <div v-if="failed" class="message"><AppAlert tone="warning" title="3D is not available">This browser cannot show 3D (WebGL). Try turning on hardware acceleration in its settings, or another browser.</AppAlert></div>
    <template v-else>
      <canvas ref="canvas" class="space" tabindex="-1" :class="{ pointing: hover || overCut, placing: work.tool.value || cut.draft.value, own: hover?.type === 'opening' && hover.key === ed.selection?.id && !ed.readOnly, dragging, free: spaceDown, turning: isTurning }" role="img" aria-label="The building in 3D" @wheel="onWheel" @dblclick="onDouble" @contextmenu.prevent @mousedown.middle.prevent @pointerdown="onDown" @pointermove="onMove" @pointerup="onUp" @pointercancel="onLeave" @pointerleave="onLeave"></canvas>
      <SpaceHandles v-if="overlay" :overlay="overlay" @grab="hold" @point="holdPoint" />
      <SpaceCube v-if="axes && !empty && !walking" :axes="axes" @look="lookFrom" @start="grabCube" @turn="turnCube" @stop="dropCube" />
      <div v-if="dragging" class="hint-bar floating" role="status">Hold Shift to move it freely · Esc to put it back</div>
      <div v-else-if="work.tool.value && !empty" class="hint-bar floating" role="status">Click a wall to put {{ TOOL_NAME[work.tool.value] }} there · Esc when done</div>
      <div v-else-if="cut.active.value && !empty" class="hint-bar floating" role="status">{{ cutHint }}</div>
      <div v-else-if="empty" class="hint-bar floating" role="status">Nothing to show yet: draw walls in 2D first</div>
      <div v-else-if="walking && fresh" class="hint-bar floating" role="status">Drag to look around · W A S D to walk, faster with Shift · Double-click the floor to go there{{ hasStairs ? ' · Stairs take you to other floors' : '' }} · Esc to leave</div>
      <div v-else-if="loose.length && !walking" class="hint-bar floating" role="status">The place of {{ loose.join(', ') }} is a guess: line up the floors in 1 · Plan</div>
      <div class="views">
        <ChoiceGroup v-model="camera" class="floating" label="Camera" :options="empty ? CAMERAS.slice(0, 3) : CAMERAS" />
        <template v-if="walking"><SelectField v-if="levels.length > 1" class="floating walk-floor" label="Floor" :options="levels" :model-value="ed.spaceFloorId" @update:model-value="toFloor" /></template>
        <template v-else>
        <ChoiceGroup v-if="ed.project!.floors.length > 1" v-model="scope" class="floating" label="Floors" :options="SCOPES" />
        <ChoiceGroup v-model="wallMode" class="floating" label="Walls" :options="WALLS" />
        <ChoiceGroup v-if="anyDoors" class="floating" label="Doors" :options="DOORS" :model-value="ed.doorsOpen" @update:model-value="ed.openDoors" />
        <div class="group floating"><IconButton v-if="canFace" icon="straight" label="Look straight at it" keys="L" tip="up" @click="faceIt" /><IconButton icon="fit" :label="canFace ? 'Zoom to it, or to all' : 'Fit to view'" keys="F" tip="up" @click="zoomIn" /></div>
        </template>
      </div>
    </template>
  </main>
</template>
