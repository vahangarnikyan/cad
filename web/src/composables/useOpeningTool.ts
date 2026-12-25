import { computed, type Ref } from 'vue';
import { findRoom, OPENING_DEFAULTS, placeOpenings, positionOn } from '../lib/walls/openings';
import { snapToBody } from '../lib/walls/snapping';
import { useEditor } from '../stores/editor';
import type { Opening, Pt } from '../types';

/**
 * The Door, Window and Roller door tools: each click puts one in the wall under the cursor.
 * scale: meters per plan unit. reach: snap distance in plan units.
 */
export function useOpeningTool(o: { hover: Ref<Pt | null>; scale: Ref<number>; reach: Ref<number> }) {
  const ed = useEditor();
  const type = computed(() => (ed.tool === 'door' || ed.tool === 'window' || ed.tool === 'roller' ? ed.tool : null));

  function spot(p: Pt): Omit<Opening, 'id'> | null {
    const d = ed.design;
    if (!type.value || !d) return null;
    const on = snapToBody(p, d.walls, o.reach.value);
    if (!on) return null;
    const width = ((type.value !== 'roller' && ed.nextType(type.value)?.width) || OPENING_DEFAULTS[type.value].width) / o.scale.value;
    const pos = findRoom(on.seg, d.walls, d.openings, positionOn(on.seg, p), width);
    return pos === null ? null : ed.facingIn({ type: type.value, wall: on.seg.wall.id, seg: on.seg.index, pos, width });
  }

  const preview = computed(() => {
    const at = o.hover.value && spot(o.hover.value);
    return at ? placeOpenings([{ id: 'preview', ...at }], ed.design!.walls)[0] : null;
  });

  function click(p: Pt) {
    const at = spot(p);
    if (at) {
      const id = ed.addOpening(at);
      // Its options are in the sidebar right away, and the next click places another one.
      if (at.type !== 'roller') ed.selection = { type: 'opening', id };
    }
    else if (snapToBody(p, ed.design!.walls, o.reach.value)) ed.flash('There is not enough free wall here.', 'error');
    else ed.flash('Click on a wall.', 'error');
  }

  return { type, preview, click };
}
