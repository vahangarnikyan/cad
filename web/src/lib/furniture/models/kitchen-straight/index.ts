import { alongWalls, type Model } from '../../kit';

const model: Model = {
  id: 'kitchen-straight',
  category: 'kitchen',
  label: 'Straight',
  ...alongWalls('straight'),
};

export default model;
