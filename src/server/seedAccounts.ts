import { sql } from 'kysely';
import { BRAND } from '../shared/brand.ts';
import { audit } from './audit.ts';
import { hashPassword, passwordProblem } from './auth/password.ts';
import type { Db } from './db.ts';
import { createOrganization } from './routes/auth.ts';
import { initialsOf } from '../shared/haccp/format.ts';

type Account = { email: string; password: string; name: string };

/** Links a staff person to the account if it has none, so the account can record checks. Returns whether it did. */
/** Links the account with that e-mail to a new team person, so it can record checks; false when already linked. */
export async function ensureStaffPerson(tx: Db, organizationId: string, email: string, kitchenRole: 'owner' | 'cook') {
  const u = await tx.selectFrom('app_user').select(['id', 'name', 'person_id']).where(sql<string>`lower(email)`, '=', email.toLowerCase()).executeTakeFirstOrThrow();
  if (u.person_id) return false;
  const parts = u.name.trim().split(/\s+/);
  const lastName = parts.length > 1 ? parts.pop()! : parts[0]!;
  const firstName = parts.length ? parts.join(' ') : null;
  const p = await tx.insertInto('person').values({ organization_id: organizationId, first_name: firstName, last_name: lastName, is_staff: true, kitchen_role: kitchenRole, initials: initialsOf(firstName, lastName).slice(0, 6) }).returning('id').executeTakeFirstOrThrow();
  await tx.updateTable('app_user').set({ person_id: p.id }).where('id', '=', u.id).execute();
  await audit(tx, organizationId, null, { action: 'staff.updated', entityType: 'person', entityId: p.id, diff: { userId: [null, u.id] } });
  return true;
}

/** Creates an account with the role Mitarbeiter:in, linked to `personId` when given. */
export async function createStaffUser(tx: Db, organizationId: string, a: Account, personId: string | null = null) {
  const role = await tx.selectFrom('role').select('id').where('organization_id', '=', organizationId).where('builtin_key', '=', 'staff').executeTakeFirstOrThrow();
  const user = await tx.insertInto('app_user').values({ organization_id: organizationId, email: a.email, name: a.name, password_hash: await hashPassword(a.password), person_id: personId }).returning('id').executeTakeFirstOrThrow();
  await tx.insertInto('role_grant').values({ organization_id: organizationId, user_id: user.id, role_id: role.id }).execute();
  await audit(tx, organizationId, null, { action: 'user.created', entityType: 'app_user', entityId: user.id });
}

/**
 * Creates the first organisation with an admin (Inhaber:in, setup finished) and a staff user (Mitarbeiter:in), for test
 * and staging installs. Both get a linked person in the team, so both can record checks. Idempotent: an existing
 * organisation or user is left as it is, passwords included; only a missing team person is added. Never logs a password.
 */
export async function seedAccounts(db: Db, v: { organizationName: string; admin: Account; user?: Account }) {
  const done: string[] = [];
  for (const a of [v.admin, v.user]) {
    const problem = a && passwordProblem(a.password);
    if (problem) throw new Error(`Passwort für ${a.email}: ${problem}`);
  }
  await db.transaction().execute(async (tx) => {
    // The same lock as POST /setup, so the two never both create an organisation.
    await sql`select pg_advisory_xact_lock(4711)`.execute(tx);
    let org = await tx.selectFrom('organization').select('id').orderBy('created_at').executeTakeFirst();
    const exists = (email: string) => tx.selectFrom('app_user').select('id').where(sql<string>`lower(email)`, '=', email.toLowerCase()).executeTakeFirst();
    if (!org) {
      const { org: created, user } = await createOrganization(tx, { name: v.organizationName, isDemo: false, hostname: null, admin: { email: v.admin.email, name: v.admin.name, passwordHash: await hashPassword(v.admin.password) } });
      await audit(tx, created.id, null, { action: 'organization.setup', entityType: 'organization', entityId: created.id });
      await audit(tx, created.id, null, { action: 'user.created', entityType: 'app_user', entityId: user.id });
      org = created;
      done.push(`Organisation und Admin ${v.admin.email} angelegt`);
    } else if (!(await exists(v.admin.email))) {
      throw new Error(`Es gibt schon eine Organisation, aber keinen Zugang ${v.admin.email}. Lege ihn in der Verwaltung an.`);
    } else done.push(`Admin ${v.admin.email} gibt es schon (unverändert)`);
    if (await ensureStaffPerson(tx, org.id, v.admin.email, 'owner')) done.push(`Admin ${v.admin.email} mit einer Person im Team verknüpft`);

    if (v.user) {
      if (await exists(v.user.email)) done.push(`Zugang ${v.user.email} gibt es schon (unverändert)`);
      else {
        await createStaffUser(tx, org.id, v.user);
        done.push(`Zugang ${v.user.email} (Mitarbeiter:in) angelegt`);
      }
      if (await ensureStaffPerson(tx, org.id, v.user.email, 'cook')) done.push(`Zugang ${v.user.email} mit einer Person im Team verknüpft`);
    }
  });
  return done;
}

/** Reads ADMIN_EMAIL/ADMIN_PASSWORD (required) and TEST_EMAIL/TEST_PASSWORD (optional, both or neither). */
export function accountsFromEnv(env: NodeJS.ProcessEnv) {
  const pair = (prefix: string) => {
    const email = env[`${prefix}_EMAIL`]?.trim();
    const password = env[`${prefix}_PASSWORD`];
    if (!email && !password) return undefined;
    if (!email || !password) throw new Error(`${prefix}_EMAIL und ${prefix}_PASSWORD gehören zusammen.`);
    return { email, password };
  };
  const admin = pair('ADMIN');
  if (!admin) throw new Error('ADMIN_EMAIL und ADMIN_PASSWORD fehlen.');
  const user = pair('TEST');
  return {
    organizationName: env.ORGANIZATION_NAME?.trim() || BRAND.name,
    admin: { ...admin, name: 'Admin' },
    user: user && { ...user, name: 'Test-Zugang' },
  };
}
