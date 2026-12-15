import { bakeryPack } from './bakery.ts';
import { butcherPack } from './butcher.ts';
import { cateringPack } from './catering.ts';
import { commonPack } from './common.ts';
import { farmShopPack } from './farm-shop.ts';
import { foodTruckPack } from './food-truck.ts';
import { imbissPack } from './imbiss.ts';
import { restaurantPack } from './restaurant.ts';
import { testPack } from './test-pack.ts';
import type { Pack, PackTemplate } from './types.ts';

/** The seven business-type packs offered in the wizard (the test pack stays in tests and fixtures). */
export const PACKS: Pack[] = [restaurantPack, imbissPack, foodTruckPack, bakeryPack, butcherPack, cateringPack, farmShopPack];

export const packByKey = (key: string) => PACKS.find((p) => p.key === key);

/** The shipped German text of a template (for capture translations: only unchanged texts are translated). */
export function packTemplate(packKey: string | null, templateKey: string): PackTemplate | null {
  if (!packKey) return null;
  const pack = packKey === 'common' ? commonPack : packKey === 'test' ? testPack : packByKey(packKey);
  return pack?.templates.find((t) => t.key === templateKey) ?? null;
}
