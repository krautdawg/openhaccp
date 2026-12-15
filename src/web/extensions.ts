import type { ComponentType } from 'react';
import type { Me } from '../shared/auth.ts';
import type { NavItem } from './lib/nav.ts';

/**
 * Extension slots of the web app for a fork (for example a hosted edition with a billing page and a read-only banner).
 * A fork puts `src/cloud/web/index.ts` (or .tsx) next to `src/web` with a default export of one WebExtension; Vite
 * bundles it when it exists. Nothing there: every slot is empty and the app is unchanged.
 */
export interface WebExtension {
  /** Signed-in pages inside the shell, path relative to /app (e.g. "/abo"). */
  routes?: { path: string; component: ComponentType<{ me: Me }> }[];
  /** Navigation entries (rail, phone "Mehr" sheet, command palette); labels are keys of `texts`. */
  nav?: NavItem[];
  /** Shown above every signed-in page, under the built-in banners; render nothing when there is nothing to say. */
  banners?: ComponentType<{ me: Me }>[];
  /** Interface texts for the keys above, German and English (lang/index.ts merges them). */
  texts?: { de: Record<string, string>; en: Record<string, string> };
}

const found = Object.values(import.meta.glob<{ default: WebExtension }>('../cloud/web/index.{ts,tsx}', { eager: true }));

export const webExtension: Required<WebExtension> = {
  routes: found.flatMap((m) => m.default.routes ?? []),
  nav: found.flatMap((m) => m.default.nav ?? []),
  banners: found.flatMap((m) => m.default.banners ?? []),
  texts: { de: Object.assign({}, ...found.map((m) => m.default.texts?.de)), en: Object.assign({}, ...found.map((m) => m.default.texts?.en)) },
};
