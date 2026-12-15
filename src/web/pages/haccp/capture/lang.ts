import type { Me } from '../../../../shared/auth.ts';
import { LANGS, type Lang } from '../../../../shared/haccp/i18n.ts';
import type { UiLang } from '../../../../shared/lang.ts';
import { de } from '../../../i18n/de.ts';
import { deviceLang, type Key } from '../../../i18n/index.ts';
import { ApiError } from '../../../lib/api.ts';
import type { T } from './today.ts';

/**
 * The capture language (design.md §6): a station uses its profile's default, or the device choice if the profile
 * offers it; a personal account the device choice, else the linked person's language, else the UI language
 * (German or English). Stations ignore the UI language.
 */
export function baseLang(me: Me, uiLang: UiLang = 'de'): Lang {
  const device = deviceLang();
  const p = me.stationProfile;
  if (me.station && p) return device && p.languages.includes(device) ? device : p.defaultLanguage;
  return device ?? me.staffLanguage ?? uiLang;
}

/** Languages the language button offers: the station's list, else all seven. */
export const languagesFor = (me: Me): readonly Lang[] => (me.station && me.stationProfile ? me.stationProfile.languages : LANGS);

/** A server problem in the capture language: `problem.<code>` from the catalog, else the German title of the server. */
export function problemText(err: unknown, t: T, lang: Lang): { code: string; text: string; detail?: string } {
  if (!(err instanceof ApiError)) return { code: 'network', text: t('problem.network') };
  const code = err.problem.type.split('/').pop() ?? '';
  const key = `problem.${code}`;
  const text = key in de ? t(key as Key) : err.problem.title;
  // Server details are German; in another language the catalog text says enough.
  return { code, text, detail: lang === 'de' && err.problem.detail !== text ? err.problem.detail : undefined };
}

/** The catalog text of a problem code, or the code itself when the catalog has none (queued items). */
export const problemCodeText = (code: string, t: T) => (`problem.${code}` in de ? t(`problem.${code}` as Key) : code);
