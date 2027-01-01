import { box, colorIn, glass, hearth, length, numberIn, type FurnitureValues, type Model } from '../../kit';

/** The steel around the fire, and what is left at least of the wall beside and above it. */
const [STEEL, EDGE] = [0.03, 0.1];
const LEDGE = 0.07;
/** What is left at least behind glass on a side. */
const BEHIND = 0.08;

/** Where everything is. x and y are of what goes up; the ledge can go on to the sides and to the front. */
function placeOf(v: FurnitureValues) {
  const [w, d, raise] = [numberIn(v, 'width'), numberIn(v, 'depth'), numberIn(v, 'raise')];
  const [left, right, out] = ['left', 'right', 'out'].map((key) => (v.ledge ? numberIn(v, key) : 0));
  const x = [-w / 2 + left, w / 2 - right] as const;
  const [onLeft, onRight] = [v.glass === 'left' || v.glass === 'both', v.glass === 'right' || v.glass === 'both'];
  const wide = numberIn(v, 'glassWidth');
  const from = onLeft ? x[0] : onRight ? x[1] - wide : (x[0] + x[1] - wide) / 2;
  const front = d - out;
  const top = raise + numberIn(v, 'glassHeight');
  return {
    x, front, raise, top, onLeft, onRight,
    /** Of the steel with the fire in it. */
    fire: { x: [from, onLeft && onRight ? x[1] : from + wide] as const, y: [front - (v.glass === 'front' ? Math.min(0.4, front - BEHIND) : numberIn(v, 'sideGlass')), front] as const },
    height: v.ceiling ? top + 0.15 : Math.max(numberIn(v, 'height'), top + 0.15),
  };
}
/** The ledge and the glass fit in what there is. */
function settle(v: FurnitureValues): FurnitureValues {
  const at = (key: string, most: number) => +Math.min(numberIn(v, key), most).toFixed(3);
  const [w, d] = [numberIn(v, 'width'), numberIn(v, 'depth')];
  const left = at('left', w - 0.7);
  const right = at('right', w - 0.7 - left);
  const out = at('out', d - 0.35);
  const body = v.ledge ? { w: w - left - right, d: d - out } : { w, d };
  return { ...v, left, right, out, glassWidth: at('glassWidth', body.w - (v.glass === 'front' ? 2 * EDGE : EDGE)), sideGlass: at('sideGlass', body.d - BEHIND) };
}

const model: Model = {
  id: 'fireplace-glass',
  category: 'fireplace',
  label: 'With glass',
  anchor: 'back',
  pull: { x: 'width', y: 'depth' },
  fields: [
    { key: 'glass', label: 'Glass', title: 'In front, and around the corner on the left, on the right or on both sides, as seen from in front of it', kind: 'choice', options: [{ value: 'front', label: 'Front' }, { value: 'left', label: '+ Left' }, { value: 'right', label: '+ Right' }, { value: 'both', label: 'U-shape' }], start: 'both' },
    { ...length('glassWidth', 'Width of the glass', [0.4, 2.5], 1), when: (v) => v.glass !== 'both' },
    { ...length('sideGlass', 'Depth of the side glass', [0.2, 0.9], 0.4), when: (v) => v.glass !== 'front' },
    length('glassHeight', 'Height of the glass', [0.3, 1], 0.5),
    length('raise', 'Glass above the floor', [0.1, 1], 0.45),
    length('width', 'Width in all', [0.8, 4], 1.4), length('depth', 'Depth in all', [0.4, 1.3], 0.7),
    { key: 'ceiling', label: 'Up to the ceiling', kind: 'toggle', start: true },
    { ...length('height', 'Height', [0.6, 2.5], 1.5), when: (v) => !v.ceiling },
    { key: 'ledge', label: 'Ledge below the glass', kind: 'toggle', start: true },
    { ...length('out', 'Ledge stands out in front', [0, 0.6], 0.1), when: (v) => !!v.ledge },
    { ...length('left', 'Ledge goes on to the left', [0, 2.5], 0), when: (v) => !!v.ledge },
    { ...length('right', 'Ledge goes on to the right', [0, 2.5], 0), when: (v) => !!v.ledge },
    { key: 'body', label: 'Color around and above the glass', kind: 'color', start: '#4b5154' },
    { key: 'base', label: 'Color below the glass', kind: 'color', start: '#e4e2dc' },
    { key: 'ledgeColor', label: 'Color of the ledge', kind: 'color', start: '#2f3335', when: (v) => !!v.ledge },
  ],
  settle,
  seenFrom: (v) => (v.glass === 'right' ? 'right' : 'left'),
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'depth'), height: placeOf(v).height }),
  parts(v) {
    const { x, front, raise, top, onLeft, onRight, fire, height } = placeOf(v);
    const [w, d, body] = [numberIn(v, 'width'), numberIn(v, 'depth'), colorIn(v, 'body')];
    const open = { x: [fire.x[0] + (onLeft ? 0 : STEEL), fire.x[1] - (onRight ? 0 : STEEL)] as const, z: [raise + STEEL, top - STEEL] as const };
    const [near, far] = [0.006, 0.014];
    return [
      box([-w / 2, w / 2, 0, front, 0, v.ledge ? raise - LEDGE : raise], colorIn(v, 'base')),
      ...(v.ledge ? [box([-w / 2, w / 2, 0, d, raise - LEDGE, raise], colorIn(v, 'ledgeColor'), 'body')] : []),
      ...hearth({ x: fire.x, y: fire.y, z: [raise, top], open }, '#2b2e30'),
      // Beside the fire, and behind it.
      ...(onLeft ? [] : [box([x[0], fire.x[0], 0, front, raise, top], body)]),
      ...(onRight ? [] : [box([fire.x[1], x[1], 0, front, raise, top], body)]),
      box([...fire.x, 0, fire.y[0], raise, top], body),
      box([...x, 0, front, top, height], body, 'body'),
      glass([open.x[0] + (onLeft ? near : 0), open.x[1] - (onRight ? near : 0), front - far, front - near, ...open.z], 'line'),
      ...(onLeft ? [glass([x[0] + near, x[0] + far, fire.y[0] + 0.02, front - far, ...open.z], 'line')] : []),
      ...(onRight ? [glass([x[1] - far, x[1] - near, fire.y[0] + 0.02, front - far, ...open.z], 'line')] : []),
    ];
  },
  rise(v, to) {
    const { x, front, height } = placeOf(v);
    return v.ceiling ? [box([...x, 0, front, height, to], colorIn(v, 'body'))] : [];
  },
  marks(v) {
    const { x, y } = placeOf(v).fire;
    return [{ outline: [{ x: x[0], y: y[0] }, { x: x[1], y: y[0] }, { x: x[1], y: y[1] }, { x: x[0], y: y[1] }], plan: 'under' }];
  },
};

export default model;
