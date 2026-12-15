import { randomUUID } from 'node:crypto';

/** Public credentials of the demo kitchen (shown on the demo's sign-in page): the owner and one cook. */
export const DEMO_LOGIN = { email: 'admin@openhaccp.example', password: 'openhaccp-admin' };
export const DEMO_STAFF_LOGIN = { email: 'test@openhaccp.example', password: 'openhaccp-test' };
export const DEMO_LOGINS = [
  { role: 'Inhaber:in', hint: 'Sieht alles: Plan, Team, Protokoll und Export.', ...DEMO_LOGIN },
  { role: 'Mitarbeiter:in', hint: 'Erfasst die Kontrollen des Tages.', ...DEMO_STAFF_LOGIN },
];

/** Per-process secret: only the demo seed may run setup on a demo instance (and its organisation is marked as demo). */
export const DEMO_SEED_KEY = randomUUID();
