import { colorIn, ellipse, LAMP_COLORS, length, numberIn, POLE, post, type Model } from '../../kit';

const model: Model = {
  id: 'lamp-straight',
  category: 'floorLamp',
  label: 'Straight',
  anchor: 'middle',
  round: true,
  power: true,
  fields: [length('width', 'Diameter of the shade', [0.25, 0.6], 0.4), length('height', 'Height', [1.2, 2], 1.6), ...LAMP_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'width'), height: numberIn(v, 'height') }),
  parts(v) {
    const [r, h, frame] = [numberIn(v, 'width') / 2, numberIn(v, 'height'), colorIn(v, 'frame')];
    const foot = Math.min(0.14, r);
    // The shade is wider below.
    const top = 0.78;
    return [
      post(ellipse(0, 0, foot, foot), 0, 0.02, frame, 'under'),
      post(ellipse(0, 0, POLE, POLE, 12), 0.02, h - 0.27, frame),
      post(ellipse(0, 0, r * top, r * top), h - 0.27, h, colorIn(v, 'shadeColor'), 'body', 1 / top),
    ];
  },
};

export default model;
