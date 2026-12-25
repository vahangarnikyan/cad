import type { DoorType, Opening, WindowType } from '../types';
import { newDoor } from './doors';
import { openingArch, openingHeight } from './walls/openings';
import { newWindow } from './windows';

/** Windows and doors have types, which belong to the project: all of one type are the same. */
export interface Types {
  window: WindowType;
  door: DoorType;
}
export type TypeKind = keyof Types;
export type AnyType = Types[TypeKind];
/** What a type looks like, without its name. */
export type AnyLook = Omit<WindowType, 'id' | 'name'> | Omit<DoorType, 'id' | 'name'>;
/** key: where they are in the settings of the project. field: where a window or door keeps the id of its type. */
export const TYPE_KINDS = {
  window: { key: 'windows', field: 'windowType', letter: 'W', one: 'window', many: 'windows' },
  door: { key: 'doors', field: 'doorType', letter: 'D', one: 'door', many: 'doors' },
} as const;
/** Null for roller doors, which have none. */
export const kindOf = (o: Pick<Opening, 'type'>): TypeKind | null => (o.type === 'roller' ? null : o.type);
export function typeIdOf(o: Opening): string | undefined {
  const kind = kindOf(o);
  return kind ? o[TYPE_KINDS[kind].field] : undefined;
}
/** The first of W1, W2, ... or D1, D2, ... that is not taken. */
export function nextName(kind: TypeKind, types: Pick<AnyType, 'name'>[]): string {
  const { letter } = TYPE_KINDS[kind];
  for (let n = 1; ; n++) if (!types.some((t) => t.name === letter + n)) return letter + n;
}
/** What the first one looks like. */
export const freshLook = (kind: TypeKind): AnyLook => (kind === 'window' ? newWindow() : newDoor());
/** What one that has no type yet starts from: its own size, as plain as it was drawn. width in meters. */
export function lookFrom(o: Opening, width: number): AnyLook {
  const size = { width: Math.round(width * 1000) / 1000, height: openingHeight(o) };
  if (o.type === 'window') return { ...newWindow(), layout: { opens: 'fixed', glass: 'clear' }, ...size };
  const door = newDoor();
  return { ...door, opens: isWide(width) ? 'double' : 'hinged', frame: o.frame ?? door.frame, ...size };
}
/** Doors without a type get two leaves from here on, in meters. */
export const isWide = (width: number) => width > 1.4;
const archOf = (t: AnyType) => openingArch({ type: 'window', arch: t.arch } as Opening, t.width, t.height) || undefined;
/** What an opening takes over from its type. scale: meters per plan unit. */
export const sizeFrom = (kind: TypeKind, t: AnyType, scale: number): Partial<Opening> & { width: number } => ({ [TYPE_KINDS[kind].field]: t.id, width: t.width / scale, height: t.height, arch: archOf(t), ...(kind === 'door' && { frame: (t as DoorType).frame }) });
/** Without a type: what is left of that. */
export const untyped = (kind: TypeKind): Partial<Opening> => ({ [TYPE_KINDS[kind].field]: undefined, arch: undefined });
