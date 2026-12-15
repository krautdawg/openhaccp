import { bakeryPack } from './bakery.ts';
import { butcherPack } from './butcher.ts';
import { cateringPack } from './catering.ts';
import { farmShopPack } from './farm-shop.ts';
import { foodTruckPack } from './food-truck.ts';
import { imbissPack } from './imbiss.ts';
import { restaurantPack } from './restaurant.ts';
import type { Pack } from './types.ts';

/** The seven business-type packs offered in the wizard (the test pack stays in tests and fixtures). */
export const PACKS: Pack[] = [restaurantPack, imbissPack, foodTruckPack, bakeryPack, butcherPack, cateringPack, farmShopPack];

export const packByKey = (key: string) => PACKS.find((p) => p.key === key);
