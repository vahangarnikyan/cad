import type { El, ElKind } from '../types';

/** Only what tells one sort of element from another. */
export type Sort = Pick<El, 'kind' | 'wireOut'>;

/** Elements mounted on a wall face; the rest (lights) are placed freely. */
const WALL_MOUNTED: ElKind[] = ['power_entry', 'generator', 'main_box', 'local_box', 'socket', 'fan', 'switch', 'roller_motor'];
/** What can be a cable end instead: for power, or for a light. */
export const canBeWireOut = (kind: ElKind): kind is 'socket' | 'light' => kind === 'socket' || kind === 'light';
/** A cable that comes out of the wall, to connect something to it. It is wired like the socket or light that it is a variation of. */
export const isWireOut = (el: Sort) => canBeWireOut(el.kind) && !!el.wireOut;
/** Stands on its own, with its center on the element and no side to a wall. */
export const isFree = (el: Sort) => el.kind === 'riser' || (el.kind === 'light' && !isWireOut(el));
export const isWallMounted = (el: Sort) => WALL_MOUNTED.includes(el.kind) || isWireOut(el);

/** The most sockets that one frame can have. */
export const MAX_SOCKETS = 10;
/** How many sockets there are in the frame of a socket; 1 for everything else. */
export const socketCount = (el: Sort & Pick<El, 'count'>) => (el.kind === 'socket' && !isWireOut(el) ? (el.count ?? 1) : 1);
