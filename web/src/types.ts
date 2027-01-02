export interface Pt {
  x: number;
  y: number;
}

/** x, y in plan units; z in meters above the floor's finished level. */
export interface Pt3 extends Pt {
  z: number;
}

export type ProjectType = 'house' | 'commercial' | 'apartment';

/** Geometry is stored in plan units: pixels of the uploaded plan image. floor.scale converts to meters. */
/** A wall is a polyline: points.length >= 2, and thickness[i] belongs to the segment points[i]..points[i+1]. */
export interface Wall {
  id: string;
  points: Pt[];
  thickness: number[];
  kind?: 'exterior' | 'interior';
}
/** One straight piece of a wall. */
export interface WallSeg {
  wall: Wall;
  index: number;
  a: Pt;
  b: Pt;
  thickness: number;
}
/** A door, window or roller door in one segment of a wall. It has no position of its own, so it always follows the wall. */
export interface Opening {
  id: string;
  type: 'door' | 'window' | 'roller';
  wall: string;
  seg: number;
  /** Distance from the segment's start to the middle of the opening, in plan units. */
  pos: number;
  /** In plan units. */
  width: number;
  /** Meters; null/undefined uses the default for the type. */
  height?: number | null;
  /** Bottom edge above the floor, in meters (windows only). */
  sill?: number | null;
  /** Doors: width of the frame at each side, inside the opening, in meters; null/undefined uses the default. */
  frame?: number | null;
  /** Windows: id of a WindowType in the project's settings; its width, height and arch are kept here as well. Without it, a plain window. */
  windowType?: string;
  /** Doors: the same, with the id of a DoorType. Its frame is kept here as well. */
  doorType?: string;
  /** Windows and doors with a type: how much higher the middle of the top is than its ends, in meters. */
  arch?: number;
  /** Doors: opens to the other side of the wall / is hinged at the other edge. Roller doors: the same for where the motor is. Windows: the inside is on the other side. */
  flipSide?: boolean;
  flipHinge?: boolean;
  /** Roller doors: moved by hand, so there is no motor to connect. */
  manual?: boolean;
}
/**
 * How a section of a window opens. left, right: hinged there, as seen from inside. turnLeft, turnRight: the same, and it tilts.
 * tilt: hinged at the bottom. top: hinged at the top. slideLeft, slideRight: where it moves to.
 */
export type WindowOpens = 'fixed' | 'left' | 'right' | 'turnLeft' | 'turnRight' | 'tilt' | 'top' | 'slideLeft' | 'slideRight';
/** panel: no glass, but a board in the color of the frame. */
export type WindowGlass = 'clear' | 'frosted' | 'tinted' | 'panel';
export interface WindowSection {
  opens: WindowOpens;
  outward?: boolean;
  glass: WindowGlass;
  noHandle?: boolean;
}
/** Parts next to each other (x, from the left as seen from inside) or above each other (y, from the top). sizes: the share that each takes, 1 together. */
export interface WindowSplit {
  dir: 'x' | 'y';
  sizes: number[];
  parts: WindowPart[];
}
export type WindowPart = WindowSection | WindowSplit;
export type WindowMaterial = 'pvc' | 'aluminium' | 'wood';
/** What windows that are the same have in common; a change to it changes them all. Lengths in meters. */
export interface WindowType {
  id: string;
  name: string;
  width: number;
  height: number;
  /** How much higher the middle of the top is than its ends; without it, the top is straight. */
  arch?: number;
  layout: WindowPart;
  material: WindowMaterial;
  inside: string;
  outside: string;
  /** Width of the frame and of the bars, as seen from the front. */
  profile: number;
  panes: 2 | 3;
  /** A board on the sill inside, and a ledge outside. */
  board?: boolean;
  ledge?: boolean;
}
/**
 * How a door opens. double: two equal leaves; uneven: a wide one and a narrow one. slide: in front of the wall; pocket: into
 * it; patio: two panels, one of which glides past the other. fold2, fold4: panels that fold. passage: nothing in it.
 */
export type DoorOpens = 'hinged' | 'double' | 'uneven' | 'slide' | 'pocket' | 'patio' | 'fold2' | 'fold4' | 'passage';
/** panels2..4: raised or sunk panels. bars: glass with bars. half: glass above a panel. glass: all of it. */
export type LeafStyle = 'flat' | 'panels2' | 'panels3' | 'panels4' | 'bars' | 'half' | 'glass';
export type DoorMaterial = 'painted' | 'wood' | 'pvc' | 'aluminium' | 'steel' | 'glass';
export type DoorHandle = 'lever' | 'bar' | 'knob' | 'none';
/**
 * What doors that are the same have in common. It is described as seen from the side that it opens to, hinged at the left;
 * each door says for itself which side that is and whether it is mirrored. Lengths in meters.
 */
export interface DoorType {
  id: string;
  name: string;
  width: number;
  height: number;
  arch?: number;
  opens: DoorOpens;
  style: LeafStyle;
  glass: Exclude<WindowGlass, 'panel'>;
  material: DoorMaterial;
  /** On the side that it opens to, and on the other one. */
  inside: string;
  outside: string;
  frameInside: string;
  frameOutside: string;
  /** Width of the frame, 0 for none. */
  frame: number;
  /** Width of the trim on the wall around it. */
  trim?: number;
  threshold?: boolean;
  handle: DoorHandle;
  /** Widths of fixed panels beside the leaves, and the height of a light above. */
  hingeSide?: number;
  handleSide?: number;
  top?: number;
}
/** A line that divides an open space into areas. It is no part of the building: only areas know about it. */
export interface Separator {
  id: string;
  points: Pt[];
}
/** A column of concrete or steel, from the floor to the slab. It takes the place of the walls it is in. */
export interface Column {
  id: string;
  /** The middle. */
  x: number;
  y: number;
  shape: 'rect' | 'round';
  /** In plan units; of a round one, width is the diameter. */
  width: number;
  depth: number;
  /** Degrees: where its width points. */
  rot: number;
}
/** A straight beam under the slab. Beams that meet at a point are joined like walls. */
export interface Beam {
  id: string;
  a: Pt;
  b: Pt;
  /** In plan units. */
  width: number;
  /** Down from the slab, in meters. */
  depth: number;
}
/**
 * The distance between two points, drawn as a line with a number. x: horizontal distance, y: vertical distance,
 * slant: straight from a to b. off: how far the line is from the middle between a and b, in plan units:
 * down for x, to the right for y, to the side for slant. Points that become level or upright only allow one direction.
 */
export interface Dimension {
  id: string;
  a: Pt;
  b: Pt;
  dir: 'x' | 'y' | 'slant';
  off: number;
}
export interface Room {
  id: string;
  name: string;
  x: number;
  y: number;
}

/** roller_motor: belongs to an automatic roller door and follows it, see lib/walls/motors. */
/** riser: where cables pass through the slab. Every floor has the same risers, with the same ids, in the same place. */
/** generator: the generator, or the inlet that it is plugged into. */
export type ElKind = 'power_entry' | 'generator' | 'main_box' | 'local_box' | 'socket' | 'light' | 'fan' | 'switch' | 'riser' | 'roller_motor';
export type BoxType = 'sockets' | 'lighting';

/** Where devices sit in a main box: row and first module, both from 0. The keys are those of placeKey in lib/panel. */
export type Places = Record<string, { row: number; at: number }>;
/**
 * Isolators and RCDs of a main box, and what feeds what: main breaker, isolators, RCDs, breakers, where any step in
 * between may be left out. The ids of isolators, RCDs and the distribution blocks are unique together; null is the main breaker.
 */
export interface BoxBuild {
  /** feeder: the distribution blocks or the changeover switch, if it is connected to that instead of the main breaker. */
  isolators: { id: string; name?: string; feeder?: string }[];
  /** Two distribution blocks, one for phase and one for neutral. They hand on what comes from the main breaker, without protecting or switching it: other devices can be connected to them instead. */
  cross?: { id: string; name?: string; rating?: number };
  /** The changeover switch between utility and generator: what is connected to it can run on either. auto: changes over by itself. feeder: as for isolators, but only the blocks. */
  transfer?: { id: string; name?: string; auto?: boolean; rating?: number; feeder?: string };
  /** rating: amperes; without it, the rating follows from the breakers behind the RCD and the one before it. */
  rcds: { id: string; name?: string; isolator: string | null; rating?: number }[];
  /** Per circuit: the RCD, isolator, changeover switch or distribution blocks that its breaker is connected to. */
  feeds: Record<string, string | null>;
}
export type RcdBy = 'floor' | 'boxes';
/** What a main box holds, as far as it is chosen by hand; the breakers themselves follow from the cables. */
export interface PanelSetup {
  /** Id of a manufacturer's range in lib/enclosures, or 'custom'. */
  range: string;
  rows: number;
  /** Modules per row. */
  cols: number;
  /** What the box starts from, as long as there is no build of the user's own: circuits are protected by RCDs, in groups. */
  rcd: boolean;
  /** floor: per floor, one RCD for all sockets and one for all lights and fans. boxes: one for every socket box with its lighting box. */
  rcdBy: RcdBy;
  /** Amperes; without it, the rating follows from the supply cable. */
  mainRating?: number;
  /** No main breaker: the one that feeds this box from another main box does its work. Ignored for a box fed from elsewhere. */
  noMain?: boolean;
  /** Neighbours that share a feed are joined by busbars instead of wires. */
  bus?: boolean;
  /** Choices per circuit, by the id of the element that its cable feeds, on whichever floor that is. */
  circuits?: Record<string, CircuitSetup>;
  /** Set once the user added, removed or connected something: replaces the automatic groups. */
  build?: BoxBuild;
  /** Set once a device was dragged; without it, devices are placed one after the other. Only positions: what is behind which RCD does not follow from them. */
  places?: Places;
}
export interface CircuitSetup {
  /** Amperes; without it, the rating follows from the thinnest cable. */
  rating?: number;
  /** Key of the RCD group, or null for no RCD; without it, the group follows from the type of circuit. */
  rcd?: string | null;
}

export interface El {
  id: string;
  kind: ElKind;
  x: number;
  y: number;
  /** Degrees; for wall-mounted elements, the direction pointing into the room. */
  rot: number;
  label?: string;
  /** Mounting height above the floor in meters; null/undefined uses the project default. */
  height?: number | null;
  boxType?: BoxType;
  /** Socket only: how many there are in its frame; without it, one. */
  count?: number;
  /** Socket or light only: a cable that comes out of the wall instead, for an oven or a wall lamp. */
  wireOut?: boolean;
  /** Fan only: runs on for a while after it is switched off, so it needs a constant phase as well. */
  timer?: boolean;
  /** Switch only: ids of the lights and fans it controls. */
  controls?: string[];
  /** Roller door motor only: id of its door. */
  opening?: string;
  /** Local box only: size of the access door in the ceiling below it, in meters; without it, automatic, see lib/hatches. */
  hatch?: { width: number; depth: number };
  /** Local box only: color of that door; without it, the door wears what the ceiling does. */
  hatchColor?: string;
  /** Main box only. */
  panel?: PanelSetup;
}

/** A main box can have two of the first kinds: one from the utility, and one from a generator. */
export type WireKind = 'entry' | 'generator' | 'feeder' | 'socket' | 'light' | 'fan' | 'switch' | 'motor';
/** What a cable is for: its kind, with feeders split by the type of box they go to. */
export type CableType = 'entry' | 'generator' | 'socket_feeder' | 'light_feeder' | 'socket' | 'motor' | 'light' | 'fan' | 'switch';

/** A cable run from a downstream element to the element that feeds it, or to the riser that leads to it on another floor. */
export interface Wire {
  id: string;
  from: string;
  to: string;
  kind: WireKind;
  /** Cross-section of each conductor in mm²; null/undefined uses the project's default for the cable type. */
  cut?: number | null;
  /** User-placed bends. Empty means the route is generated automatically. */
  waypoints: Pt[];
  /** Cables through a riser, as worked out by wiredDesign; never saved. */
  through?: {
    type: CableType;
    /** Height at which this floor's part ends, above this floor; it covers the whole way up or down the riser. */
    z?: number;
    /** Nothing on another floor can feed it. */
    open?: boolean;
    /** This is the part on the source's floor, of the given cable on the given floor. */
    leg?: { floor: string; wire: string };
    /** Number of conductors, on the source's floor. */
    cores?: number;
  };
}

/** A picture in the library that repeats over a wall. */
export interface Texture {
  id: string;
  kind: 'texture';
  name: string;
  file: string;
  /** Pixels. */
  width: number;
  height: number;
  /** How wide one picture is on a wall unless chosen otherwise, in meters. */
  tile_width: number;
  /** For everybody, from the admins; else the user's own. */
  shared: boolean;
}
/** For a texture that is made of tiles: how they are laid and counted. */
export interface TileSetup {
  /** Tiles in one picture. */
  across: number;
  down: number;
  perBox: number | null;
  /** For what breaks, in percent. */
  reserve: number;
  /** Whether cut pieces may be turned by 90 degrees. */
  turning: boolean;
  /** Between two tiles, in meters. None when the picture already shows it. */
  joint?: number;
  jointColor?: string;
}
/** A color or a texture: one of the two. */
export interface Look {
  color?: string;
  texture?: {
    /** Id of a Texture. */
    asset: string;
    /** Of one picture, before it is turned and without joints, in meters. Its height follows. */
    width: number;
    /** Degrees, clockwise. */
    turn: 0 | 90 | 180 | 270;
    /** Where the first whole picture is: top or bottom, left or right, as seen from in front of a wall, or on the plan for a floor. */
    corner: 'bl' | 'tl' | 'tr' | 'br';
    /** Moves it to the right and up, in meters. */
    x: number;
    y: number;
    /** For tiles; side by side without it. See lib/patterns. */
    pattern?: {
      /** shift: each row by one part of a tile more than the one before. random: each row by something else. */
      kind: 'shift' | 'random';
      /** The way the tiles are moved, as seen on the surface: x for rows, y for columns. */
      along: 'x' | 'y';
      /** For shift: 2 for half a tile, 3 for a third. */
      parts?: number;
      /** For random: another number gives another arrangement. */
      seed?: number;
    };
    /** On a piece that cuts make: from the corner of all that is divided, not of the piece, so that it goes on across the cuts. */
    whole?: boolean;
    /** The same: tiles at its edge go on across the cut until they are whole, and the piece beside it starts there. See lib/overlap. */
    fullTiles?: boolean;
  };
}
/** What a floor or a ceiling is covered with: the piece around this point wears it, see lib/patches. */
export interface Flooring extends Look {
  id: string;
  x: number;
  y: number;
}
/** The ceiling around this point: how far it is lowered, see lib/ceilings. What it is covered with is kept apart, in ceilingLooks. */
export interface Ceiling {
  id: string;
  x: number;
  y: number;
  /** From the slab down to the top of the ceiling, in meters. */
  drop: number;
  /** Below that, when it is lowered, in meters; without it, a board. */
  thickness?: number;
}
/** What an upright face between two levels of a ceiling is covered with, by the point in its middle, see lib/ceilingSides. */
export interface CeilingSide extends Look {
  id: string;
  x: number;
  y: number;
}
/** Makes the area around this point a shaft, for ducts and pipes: nothing in it is finished. */
export interface Shaft {
  id: string;
  x: number;
  y: number;
}
/** What one side of a wall is covered with. The face at this place wears it, see lib/walls/finishes. */
export interface Finish extends Look {
  id: string;
  /** Or a rectangular column: seg is one of its four sides then. */
  wall: string;
  seg: number;
  /** 1: the side of the segment's normal (-dy, dx); -1: the other one. */
  side: 1 | -1;
  /** Distance from the segment's start, in plan units. */
  pos: number;
  /** Above the floor, in meters, for a piece of a face that is cut. */
  height?: number;
}
/** Divides one side of a wall for its finishes, and nothing else: see lib/walls/patches. */
export interface WallCut {
  id: string;
  points: WallCutPoint[];
}
/** A place on a side of a wall, and what it lies on there: it goes along with that. */
export interface WallCutPoint {
  wall: string;
  seg: number;
  side: 1 | -1;
  pos: number;
  /** Above the floor, in meters. */
  height: number;
  /** An end of the face, as seen from in front of it. */
  end?: 'left' | 'right';
  level?: 'floor' | 'top';
  /** The edge of a door or window: where, from 0 to 1, from its side nearest to the start of the face and from below. */
  opening?: { id: string; x: number; y: number };
  /** A segment of another cut. */
  cut?: { id: string; seg: number };
}

/**
 * Stairs, drawn on the floor where they start; they lead to the next one up. x and y, in plan units, are the middle of
 * the edge of the first step, or the pole of a spiral. All sizes are in meters.
 */
export interface Stair {
  id: string;
  x: number;
  y: number;
  /** Degrees: the way that the first step goes. */
  rot: number;
  /** corner and winder make one turn, with a landing or with steps in it; half goes back beside itself. */
  shape: 'straight' | 'corner' | 'winder' | 'half' | 'spiral';
  /** Turns to the left instead of to the right. */
  flip?: boolean;
  width: number;
  /** Depth of a step where one walks. */
  going: number;
  /** How many times one goes up, the last one onto the floor above. Without it, as many as are comfortable. */
  count?: number;
  /** Steps before the turn; without it, half of them. */
  before?: number;
  /** solid: of concrete. beams: steps between two beams. */
  build: 'solid' | 'beams';
  /** Without boards between the steps; only with beams. */
  open?: boolean;
  /** As seen when going up. */
  railing: 'none' | 'left' | 'right' | 'both';
  color: string;
  bodyColor: string;
  railColor: string;
}

export type FurnitureCategory = 'sofa' | 'armchair' | 'coffeeTable' | 'tvUnit' | 'tv' | 'diningTable' | 'chair' | 'floorLamp' | 'fireplace' | 'robotStation' | 'kitchen';
/** What was set for a model, by the key of its field: see lib/furniture/model. */
export type FurnitureValues = Record<string, number | string | boolean | Run>;
/** A section of a kitchen. Without a width, it gets a share of what the others leave. */
export interface Unit {
  kind: string;
  width?: number;
  values?: Record<string, number | string | boolean>;
}
/** Sections above each other, or one from the floor to the top, which both rows make way for. */
export type Block = { tall: Unit } | { lower: Unit[]; upper: Unit[] };
/** Along one side, from left to right as seen from in front of it: see lib/furniture/kit/runs. */
export type Run = Block[];
/** All furniture of a type is the same. Belongs to the project. */
export interface FurnitureType {
  id: string;
  name: string;
  model: string;
  values: FurnitureValues;
}
/** x and y, in plan units, are the middle of its back, or its own middle when it has none. */
export interface Furniture {
  id: string;
  /** Kept here as well, for when its type is gone. */
  category: FurnitureCategory;
  type: string;
  x: number;
  y: number;
  /** Degrees: where its front points, as with sockets. */
  rot: number;
  /** From the floor to its underside, in meters; without it, as is usual for its model. */
  lift?: number;
  /** Does not snap to walls, and stays where it is when they move. What hangs on a wall always does. */
  free?: boolean;
}

export interface FloorDesign {
  walls: Wall[];
  openings: Opening[];
  rooms: Room[];
  /** Floors saved before there were any have none. */
  separators?: Separator[];
  columns?: Column[];
  beams?: Beam[];
  /** Divide the ceiling only, not the rooms. */
  ceilingSeparators?: Separator[];
  ceilings?: Ceiling[];
  ceilingSides?: CeilingSide[];
  /** For a short time there was one for the whole floor: loading a project gives it to each of the ceilings. */
  ceilingThickness?: number;
  dimensions?: Dimension[];
  finishes?: Finish[];
  flooring?: Flooring[];
  ceilingLooks?: Flooring[];
  /** These only divide finishes; see lib/patches. Without any list, the project is from before there were cuts. */
  floorCuts?: Separator[];
  ceilingCuts?: Separator[];
  wallCuts?: WallCut[];
  shafts?: Shaft[];
  stairs?: Stair[];
  furniture?: Furniture[];
  elements: El[];
  wires: Wire[];
  /** A point that every floor has in the same place, such as a corner of the house; lines the floors up. */
  anchor?: Pt;
}

export interface Floor {
  id: string;
  project_id: string;
  idx: number;
  name: string;
  ceiling_height: number;
  plan_file: string | null;
  plan_width: number | null;
  plan_height: number | null;
  /** Meters per plan unit; null until calibrated. */
  scale: number | null;
  design: FloorDesign;
}

export interface WiringSettings {
  /** local_box: every socket goes to a junction box. chain: socket to socket, the first one to the panel. */
  socketMode: 'local_box' | 'chain';
  lightMode: 'local_box' | 'chain';
  /** via_box: switch cable goes to the lighting box feeding the light. direct: switch to light. */
  switchMode: 'via_box' | 'direct';
  socketHeight: number;
  switchHeight: number;
  mainBoxHeight: number;
  /** Junction boxes sit this far below the ceiling. */
  boxCeilingOffset: number;
  /** Access doors that would be closer together than this, in meters, become one. */
  hatchJoin: number;
  routing: 'ceiling' | 'floor';
  /** Horizontal runs sit this far below the ceiling when routing is 'ceiling'. */
  routeCeilingOffset: number;
  wireStyle: 'orthogonal' | 'straight';
  slackPercent: number;
  /** How much longer a cable may get, in percent, to run together with the others of its box. */
  groupExtraPercent: number;
  /** A step aside that makes a cable less than this many degrees off straight is replaced by a slanted piece. 0: never. */
  straightenBelow: number;
  /** Cables run at least this far from the walls, in meters. */
  wallDistance: number;
  /** Feeders take the color of the circuit behind their box; 'feeder' colors the main box itself. */
  colors: Record<WireKind, string>;
  /** Default conductor cross-section per cable type, in mm². */
  cuts: Record<CableType, number>;
  /** Conductors in the cable of a switch that shares its lights with others. */
  switchCores: { two_way: number; intermediate: number };
  conductors: { phase: string; neutral: string; earth: string };
}

export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  settings: { wiring?: Partial<WiringSettings>; slabThickness?: number; /** The floor at level 0; without it, the lowest one. */ groundFloor?: string; /** Textures that are tiles, by the id of the texture. */ tiles?: Record<string, TileSetup>; windows?: WindowType[]; doors?: DoorType[]; furniture?: FurnitureType[] };
  plot_file: string | null;
  plot_width: number | null;
  plot_height: number | null;
  floors: Floor[];
}

/** As the server gives it to this user. */
export interface LoadedProject extends Project {
  editable: boolean;
  /** An example, there for everybody to look at. */
  sample: boolean;
  /** The textures on its walls, also those that were deleted from the library. */
  assets?: Texture[];
}
export interface ProjectSummary {
  id: string;
  editable: boolean;
  sample: boolean;
  name: string;
  type: ProjectType;
  floor_count: number;
  updated_at: string;
  /** Walls, doors and windows of one floor, and the types of doors, for the picture. null: nothing is drawn yet. */
  preview: (Pick<Floor, 'scale' | 'plan_width' | 'plan_height'> & Pick<FloorDesign, 'walls' | 'openings'> & { doors?: DoorType[] }) | null;
}


export interface DetectionResult {
  notes: string;
  walls: { x1: number; y1: number; x2: number; y2: number; thickness: number; kind: 'exterior' | 'interior' }[];
  openings: { type: 'door' | 'window'; x1: number; y1: number; x2: number; y2: number }[];
  rooms: { name: string; x: number; y: number }[];
  metersPerUnit: number | null;
  scaleBasis: string;
  model: string;
}

export interface Me {
  id: string;
  email: string;
  name: string;
  plan: { active: boolean; endsAt: string | null; freeSlots: number };
}
export interface Device {
  id: string;
  device: string;
  ip: string;
  last_seen_at: string;
  current: boolean;
}
export interface Subscription {
  id: string;
  quantity: number;
  period: 'month' | 'year' | 'grant';
  starts_at: string;
  ends_at: string;
  /** False when it starts later. */
  active: boolean;
  projects: string[];
}
/** Prices and amounts are in the smallest unit of the currency. */
export interface Billing {
  currency: string;
  prices: { month: number | null; year: number | null };
  minimum: number;
  maxProjects: number;
  provider: { name: 'paddle'; token: string; sandbox: boolean } | { name: 'fake' } | null;
  subscriptions: Subscription[];
  /** What another project costs until the end of the current period. */
  add: { endsAt: string; price: number | null } | null;
  orders: { id: string; kind: 'new' | 'add'; period: 'month' | 'year'; quantity: number; amount: number; currency: string; status: 'paid' | 'refunded'; created_at: string; paid_at: string | null }[];
}
