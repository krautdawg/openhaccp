import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { config } from '../config.ts';
import { DEMO_LOGIN } from '../demo/login.ts';

// The demo start page shows the repository's stars; asked from here so visitors' browsers never contact GitHub.
const stars: { n: number | null; at: number } = { n: null, at: 0 };
function githubStars() {
  if (Date.now() - stars.at > 3_600_000) {
    stars.at = Date.now();
    fetch('https://api.github.com/repos/KI-Klub-Werder-e-V/openverein', { headers: { accept: 'application/vnd.github+json', 'user-agent': 'openverein' }, signal: AbortSignal.timeout(5000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { stargazers_count?: unknown } | null) => { if (typeof j?.stargazers_count === 'number') stars.n = j.stargazers_count; }, () => {});
  }
  return stars.n;
}

export const systemRoutes: FastifyPluginAsyncZod = async (app) => {
  app.get('/health', { schema: { security: [], tags: ['system'], summary: 'Lebenszeichen und Datenbankverbindung', response: { 200: z.object({ ok: z.boolean() }) } } }, async () => {
    await sql`select 1`.execute(app.db);
    return { ok: true };
  });

  app.get('/config', { schema: { security: [], tags: ['system'], summary: 'Öffentliche Einstellungen der Instanz', response: { 200: z.object({ demo: z.boolean(), demoLogin: z.object({ email: z.string(), password: z.string() }).nullable(), demoMemberEmail: z.string().nullable(), demoResetHours: z.number().nullable(), githubStars: z.number().nullable() }) } } }, async () => ({
    demo: config.demoMode,
    demoLogin: config.demoMode ? DEMO_LOGIN : null,
    // A member of the demo club for the portal's sign-in page (asked each time: visitors may edit or remove members).
    demoMemberEmail: config.demoMode ? ((await app.db.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select('person.email').where('member.status', '=', 'active').where('person.email', 'is not', null).orderBy('member.membership_number').limit(1).executeTakeFirst())?.email ?? null) : null,
    // How often the demo starts afresh (0: never), for the demo start page.
    demoResetHours: config.demoMode ? config.demoResetHours : null,
    githubStars: config.demoMode ? githubStars() : null,
  }));
};
