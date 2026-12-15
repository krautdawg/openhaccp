import { randomUUID } from 'node:crypto';
import type { UiLang } from '../../shared/lang.ts';
import { msg } from '../lang/index.ts';

/** Public credentials of the demo kitchen (shown on the demo's sign-in page): the owner and one cook. */
export const DEMO_LOGIN = { email: 'admin@openhaccp.example', password: 'openhaccp-admin' };
export const DEMO_STAFF_LOGIN = { email: 'test@openhaccp.example', password: 'openhaccp-test' };
/** The two public accounts with role and hint in the visitor's language. */
export const demoLogins = (lang: UiLang) => [
  { role: msg(lang, 'demo.owner.role'), hint: msg(lang, 'demo.owner.hint'), ...DEMO_LOGIN },
  { role: msg(lang, 'demo.staff.role'), hint: msg(lang, 'demo.staff.hint'), ...DEMO_STAFF_LOGIN },
];

/** Per-process secret: only the demo seed may run setup on a demo instance (and its organisation is marked as demo). */
export const DEMO_SEED_KEY = randomUUID();
