import { island, type Model } from '../../kit';

const model: Model = {
  id: 'kitchen-island',
  category: 'kitchen',
  label: 'Island',
  ...island(),
};

export default model;
