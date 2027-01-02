import { alongWalls, type Model } from '../../kit';

const model: Model = {
  id: 'kitchen-u',
  category: 'kitchen',
  label: 'U-shaped',
  ...alongWalls('both'),
};

export default model;
