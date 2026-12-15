import type { FastifyRequest } from 'fastify';
import { config } from './config.ts';
import type { Db } from './db.ts';
import { todayIn } from '../shared/dates.ts';
import { APP_BASE } from '../shared/appBase.ts';

/**
 * The organisation a public request (sign-in page) is meant for. One organisation per installation: that one. Managed hosting
 * (MULTI_TENANT=true): the organisation whose host name the request came in on, or none.
 */
export async function tenantForRequest(db: Db, req: Pick<FastifyRequest, 'hostname'>) {
  const q = db.selectFrom('organization').select(['id', 'name', 'hostname']);
  if (!config.multiTenant) return q.orderBy('created_at').executeTakeFirst();
  const host = req.hostname.toLowerCase().replace(/:\d+$/, '');
  return q.where('hostname', '=', host).executeTakeFirst();
}

/** Base address for links in mails of one organisation: its own host under managed hosting, else PUBLIC_URL. */
export function baseUrlOf(org: { hostname: string | null } | undefined) {
  return config.multiTenant && org?.hostname ? `https://${org.hostname}` : config.publicUrl;
}

export async function baseUrlFor(db: Db, organizationId: string) {
  return baseUrlOf(await db.selectFrom('organization').select('hostname').where('id', '=', organizationId).executeTakeFirst());
}

/** Base address of the app's pages (under /app, decision D13) for links in mails, PDFs and invitation links. */
export const appUrlOf = (org: { hostname: string | null } | undefined) => baseUrlOf(org) + APP_BASE;
export const appUrlFor = async (db: Db, organizationId: string) => (await baseUrlFor(db, organizationId)) + APP_BASE;

/** Today in the organisation's time zone (YYYY-MM-DD): legal dates follow the office's calendar, not the server's. */
export async function orgToday(db: Db, organizationId: string) {
  const org = await db.selectFrom('organization').select('time_zone').where('id', '=', organizationId).executeTakeFirstOrThrow();
  return todayIn(org.time_zone);
}
