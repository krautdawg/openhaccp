import type { FastifyRequest } from 'fastify';
import { config } from '../config.ts';
import { isUiLang, LANG_COOKIE, type UiLang } from '../../shared/lang.ts';
import { agents } from './catalog/agents.ts';
import { core } from './catalog/core.ts';
import { server } from './catalog/server.ts';

/**
 * Server-side UI language (decision D15, design.md of suite-landing-mcp-english §4). Product-neutral (chassis).
 * Resolution: the signed-in user's stored preference, then the request's choice (cookie ui_lang), then the host
 * default (EN_HOSTS → English, every other host German).
 */

const DE = { ...core.de, ...server.de, ...agents.de };
const EN: Record<string, string> = { ...core.en, ...server.en, ...agents.en };
export type MsgKey = keyof typeof DE;

/** The default language of a host name (port ignored). */
export function hostLang(host: string | undefined): UiLang {
  const h = (host ?? '').toLowerCase().replace(/:\d+$/, '');
  return config.enHosts.includes(h) ? 'en' : 'de';
}

/** The language of this request without a user: cookie, else host default. */
export function requestLang(req: Pick<FastifyRequest, 'cookies' | 'hostname'>): UiLang {
  const c = req.cookies?.[LANG_COOKIE];
  return isUiLang(c) ? c : hostLang(req.hostname);
}

/** Full resolution: user preference (null = none stored), then request. */
export function resolveLang(req: Pick<FastifyRequest, 'cookies' | 'hostname'>, preference?: string | null): UiLang {
  return isUiLang(preference) ? preference : requestLang(req);
}

/** The text of a key in a language, German when the English is missing; `{name}` placeholders filled from vars. */
export function msg(lang: UiLang, key: MsgKey, vars?: Record<string, string | number>) {
  const text = (lang === 'en' ? EN[key] : undefined) ?? DE[key] ?? key;
  return vars ? text.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : text;
}

/** Like msg for keys built at runtime (problem codes); undefined when the key is in no catalog. */
export function msgIf(lang: UiLang, key: string): string | undefined {
  return (lang === 'en' ? EN[key] : undefined) ?? (DE as Record<string, string>)[key];
}
