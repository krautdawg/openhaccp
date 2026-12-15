import { testPack } from './test-pack.ts';
import type { Pack } from './types.ts';

/** Registered packs. L0 ships the test pack only; lane L7 replaces it with the seven business-type packs. */
export const PACKS: Pack[] = [testPack];

export const packByKey = (key: string) => PACKS.find((p) => p.key === key);
