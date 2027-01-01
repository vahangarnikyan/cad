import { colorIn, ellipse, LAMP_COLORS, length, numberIn, POLE, post, rod, type FurnitureValues, type Model } from '../../kit';

/** Its foot, from the middle. */
const FOOT = 0.15;
const SHADE = 0.18;
/** Odd, so that one of them is level at the top. */
const STEPS = 17;
/** How far down the arc ends, above the shade. */
const END = Math.PI / 9;

const model: Model = {
  id: 'lamp-arc',
  category: 'floorLamp',
  label: 'Arc',
  anchor: 'back',
  power: true,
  fields: [length('depth', 'Reach', [0.9, 2.2], 1.5), length('height', 'Height', [1.6, 2.3], 2), length('shade', 'Diameter of the shade', [0.3, 0.5], 0.35), ...LAMP_COLORS],
  size: (v) => ({ width: numberIn(v, 'shade'), depth: numberIn(v, 'depth'), height: numberIn(v, 'height') }),
  marks: (v: FurnitureValues) => {
    const [from, to] = [FOOT, numberIn(v, 'depth') - numberIn(v, 'shade') / 2];
    return [{ outline: [{ x: -POLE, y: from }, { x: POLE, y: from }, { x: POLE, y: to }, { x: -POLE, y: to }], plan: 'line' }];
  },
  parts(v) {
    const [d, h, r, frame] = [numberIn(v, 'depth'), numberIn(v, 'height'), numberIn(v, 'shade') / 2, colorIn(v, 'frame')];
    const start = h * 0.55;
    const angles = Array.from({ length: STEPS + 1 }, (_, i) => Math.PI - (i * (Math.PI - 0)) / STEPS).filter((a) => a > END);
    const last = angles[angles.length - 1];
    const wide = (d - r - FOOT) / (1 + Math.cos(last));
    /** The level piece at the top is between two of the angles. */
    const high = (h - POLE - start) / Math.sin((Math.PI * (STEPS - 1)) / 2 / STEPS);
    const arc = angles.map((a) => ({ y: FOOT + wide * (1 + Math.cos(a)), z: start + high * Math.max(0, Math.sin(a)) }));
    const end = arc[arc.length - 1];
    return [
      post(ellipse(0, FOOT, FOOT, FOOT), 0, 0.04, frame, 'body'),
      ...rod([{ y: FOOT, z: 0.04 }, ...arc], POLE, frame),
      post(ellipse(0, d - r, r * 0.45, r * 0.45), end.z - SHADE, end.z, colorIn(v, 'shadeColor'), 'body', 1 / 0.45),
    ];
  },
};

export default model;
