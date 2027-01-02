import type { Furniture, FurnitureCategory, FurnitureType, FurnitureValues } from '../../types';
import { valuesFor, type Model } from './kit/model';
import armchairClassic from './models/armchair-classic';
import armchairTub from './models/armchair-tub';
import armchairWood from './models/armchair-wood';
import chairBar from './models/chair-bar';
import chairSoft from './models/chair-soft';
import chairWood from './models/chair-wood';
import coffeeOval from './models/coffee-oval';
import coffeeRectangular from './models/coffee-rectangular';
import coffeeRound from './models/coffee-round';
import diningOval from './models/dining-oval';
import diningRectangular from './models/dining-rectangular';
import diningRound from './models/dining-round';
import fireplaceBuilt from './models/fireplace-built';
import fireplaceGlass from './models/fireplace-glass';
import fireplaceStove from './models/fireplace-stove';
import fireplaceWall from './models/fireplace-wall';
import kitchenCorner from './models/kitchen-corner';
import kitchenIsland from './models/kitchen-island';
import kitchenStraight from './models/kitchen-straight';
import kitchenU from './models/kitchen-u';
import lampArc from './models/lamp-arc';
import lampStraight from './models/lamp-straight';
import lampTripod from './models/lamp-tripod';
import robotDock from './models/robot-dock';
import robotTower from './models/robot-tower';
import sofaChaise from './models/sofa-chaise';
import sofaCorner from './models/sofa-corner';
import sofaStraight from './models/sofa-straight';
import tvFeet from './models/tv-feet';
import tvStand from './models/tv-stand';
import tvWall from './models/tv-wall';
import tvUnitClosed from './models/tvunit-closed';
import tvUnitOpen from './models/tvunit-open';
import tvUnitWall from './models/tvunit-wall';

/**
 * Furniture: a category has models, each with a shape of its own, and a model has values that can be set. What was set is
 * kept as a type of the project (SF1, TV1, ...), as with doors and windows: all of one type are the same.
 * A model is a folder in models/ that uses nothing but the kit. The rest of the app asks a model what it is like, and never which one it is.
 */
interface Category {
  label: string;
  /** What the names of its types begin with. */
  letters: string;
  /** In the middle of a sentence. */
  one: string;
  /** The first one is what it starts with. */
  models: readonly Model[];
}
export const CATEGORIES: Record<FurnitureCategory, Category> = {
  sofa: { label: 'Sofa', letters: 'SF', one: 'a sofa', models: [sofaStraight, sofaCorner, sofaChaise] },
  armchair: { label: 'Armchair', letters: 'AR', one: 'an armchair', models: [armchairClassic, armchairWood, armchairTub] },
  coffeeTable: { label: 'Coffee table', letters: 'CT', one: 'a coffee table', models: [coffeeRectangular, coffeeRound, coffeeOval] },
  tvUnit: { label: 'TV unit', letters: 'TU', one: 'a TV unit', models: [tvUnitClosed, tvUnitOpen, tvUnitWall] },
  tv: { label: 'TV', letters: 'TV', one: 'a TV', models: [tvWall, tvFeet, tvStand] },
  diningTable: { label: 'Dining table', letters: 'DT', one: 'a dining table', models: [diningRectangular, diningRound, diningOval] },
  chair: { label: 'Chair', letters: 'CH', one: 'a chair', models: [chairWood, chairSoft, chairBar] },
  floorLamp: { label: 'Floor lamp', letters: 'FL', one: 'a floor lamp', models: [lampStraight, lampTripod, lampArc] },
  fireplace: { label: 'Fireplace', letters: 'FP', one: 'a fireplace', models: [fireplaceBuilt, fireplaceGlass, fireplaceWall, fireplaceStove] },
  robotStation: { label: 'Robot station', letters: 'RS', one: 'a robot vacuum station', models: [robotDock, robotTower] },
  kitchen: { label: 'Kitchen', letters: 'KT', one: 'a kitchen', models: [kitchenStraight, kitchenCorner, kitchenU, kitchenIsland] },
};
export const CATEGORY_IDS = Object.keys(CATEGORIES) as FurnitureCategory[];
export const isCategory = (x: string): x is FurnitureCategory => Object.hasOwn(CATEGORIES, x);
const MODELS = new Map(CATEGORY_IDS.flatMap((c) => CATEGORIES[c].models).map((m) => [m.id, m]));
export const modelById = (id: string): Model | undefined => MODELS.get(id);

/** What a piece of furniture looks like. */
export interface Look {
  model: Model;
  values: FurnitureValues;
}
export const plainLook = (category: FurnitureCategory, model = CATEGORIES[category].models[0]): Look => ({ model, values: valuesFor(model) });
/** One whose type is gone, or not known here, is as plain as its category allows. */
export function lookOf(item: Pick<Furniture, 'category' | 'type'>, types: FurnitureType[]): Look {
  const type = types.find((t) => t.id === item.type);
  const model = type && modelById(type.model);
  return model ? { model, values: valuesFor(model, type.values) } : plainLook(isCategory(item.category) ? item.category : CATEGORY_IDS[0]);
}
export const categoryOf = (type: Pick<FurnitureType, 'model'>) => modelById(type.model)?.category;
/** The first of SF1, SF2, ... that is not taken. */
export function nextFurnitureName(category: FurnitureCategory, types: Pick<FurnitureType, 'name'>[]): string {
  for (let n = 1; ; n++) if (!types.some((t) => t.name === CATEGORIES[category].letters + n)) return CATEGORIES[category].letters + n;
}
/** How high its underside is. */
export const liftOf = (item: Pick<Furniture, 'lift'>, { model, values }: Look) => (model.lift ? item.lift ?? model.lift(values) : 0);
