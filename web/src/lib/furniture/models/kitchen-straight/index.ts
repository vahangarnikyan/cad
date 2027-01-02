import { alongWall, type Model } from '../../kit';

const model: Model = {
  id: 'kitchen-straight',
  category: 'kitchen',
  label: 'Straight',
  ...alongWall(),
};

export default model;
