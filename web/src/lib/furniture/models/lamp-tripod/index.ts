import { colorIn, ellipse, LAMP_COLORS, length, numberIn, post, type Model, type Part } from '../../kit';

const SHADE = 0.3;
const LEG = 0.014;

const model: Model = {
  id: 'lamp-tripod',
  category: 'floorLamp',
  label: 'Tripod',
  anchor: 'middle',
  round: true,
  power: true,
  fields: [length('width', 'Diameter', [0.4, 0.75], 0.5), length('height', 'Height', [1.2, 1.9], 1.5), ...LAMP_COLORS],
  size: (v) => ({ width: numberIn(v, 'width'), depth: numberIn(v, 'width'), height: numberIn(v, 'height') }),
  parts(v) {
    const [r, h, frame] = [numberIn(v, 'width') / 2, numberIn(v, 'height'), colorIn(v, 'frame')];
    const under = h - SHADE;
    /** One goes to the back. */
    const legs = [0, 1, 2].map((i): Part => {
      const a = ((i * 2) / 3 - 0.5) * Math.PI;
      const at = (far: number) => ellipse(Math.cos(a) * far, Math.sin(a) * far, LEG, LEG, 12);
      return { rings: [{ outline: at(r - 2 * LEG), z: 0 }, { outline: at(0.03), z: under }], color: frame };
    });
    return [...legs, post(ellipse(0, 0, 0.05, 0.05, 24), under - 0.03, under, frame), post(ellipse(0, 0, r, r), under, h, colorIn(v, 'shadeColor'), 'body')];
  },
};

export default model;
