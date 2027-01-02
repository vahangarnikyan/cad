import { alongWalls, type Model } from '../../kit';

const model: Model = {
  id: 'kitchen-corner',
  category: 'kitchen',
  label: 'L-shaped',
  ...alongWalls('corner'),
};

export default model;
