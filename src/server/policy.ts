import type { Db, Level } from './db.ts';
import { forbidden, Problem } from './http/problem.ts';

/** Permission modules. A product adds its own here, in MODULE_LABEL (src/shared/access.ts) and in ov_seed_builtin_roles. */
export const MODULES = ['persons', 'communication', 'documents', 'settings', 'audit', 'exports', 'api', 'checks', 'plan', 'deviations', 'staff', 'allergens', 'suppliers', 'haccp', 'labels'] as const;
export type Module = (typeof MODULES)[number];

/** Fields a role can hide. Restricted fields are left out of API responses, exports and search. */
export const RESTRICTABLE_FIELDS = ['note', 'birth_date', 'email', 'phone'] as const;

export interface Grant {
  roleId: string;
  roleName: string;
  permissions: Partial<Record<Module, Level>>;
  restricted: string[];
  builtinKey?: string | null;
}

export interface Actor {
  kind: 'user' | 'token';
  /** user id or token id */
  id: string;
  /** set for users, null for API tokens (audit_event.actor_user_id) */
  userId: string | null;
  name: string;
  organizationId: string;
  grants: Grant[];
  /** Second factor of a signed-in user (absent for API tokens). */
  mfa?: { required: boolean; enrolled: boolean; at: Date | null; oidc?: boolean };
  /** A signed-in user's chosen interface language (null = none); absent for API tokens. */
  uiLanguage?: 'de' | 'en' | null;
  /** 'token': a user acting through an agent's personal token (agents/tokens.ts), with narrowed grants. */
  via?: 'token';
  /** the personal token's id when via = 'token' */
  tokenId?: string;
  /** the personal token's name (the agent connection, for example "Claude") when via = 'token' */
  tokenName?: string;
}

/**
 * Product part of the agent access (agents/, decision D16): API tags that are not modules, and the module their routes
 * check, so a token limited to some modules sees them. A product without such tags leaves this empty.
 */
export const TAG_MODULES: Partial<Record<string, Module>> = { record: 'checks', sensors: 'plan', notify: 'plan', packs: 'plan', organization: 'settings' };

/** Whose reading right the values of an audit entry need, by its action, the first word of it, or its entity type; an entry about a person needs `persons` too. */
export const AUDIT_MODULES: Partial<Record<string, Module>> = {
  person: 'persons', custom_field: 'persons', saved_view: 'persons',
  file: 'documents', folder: 'documents',
  message: 'communication', 'person.letter': 'communication', mail_template: 'communication', delivery: 'communication', suppression: 'communication',
  organization: 'settings', app_user: 'settings', user: 'settings', role: 'settings', personal_token: 'settings', oauth_client: 'settings',
  api_token: 'api', webhook: 'api',
  check: 'checks', check_due: 'checks', sync_receipt: 'checks',
  area: 'plan', equipment: 'plan', site: 'plan', template: 'plan', limit_profile: 'plan', closed_day: 'plan', pack: 'plan', sensor_source: 'plan', sensor_alarm: 'plan', haccp_settings: 'plan',
  deviation: 'deviations', finding: 'deviations',
  staff: 'staff', staff_record: 'staff', supplier: 'suppliers', dish: 'allergens', haccp_concept: 'haccp',
  label_ingredient: 'labels', label_recipe: 'labels', food_label: 'labels',
  export: 'exports', inspector_link: 'exports',
};

/**
 * Product part of the agent access: API paths (without /api/v1) that are never agent tools. Here: the offline queue of
 * a device (it may carry entries measured up to 30 days ago: an agent records now, like a person), raw uploads, stored pictures and label PDFs.
 */
export const AGENT_HIDDEN_PATHS = /^\/(sync\/|ingest\/|checks\/files$|record\/files\/|staff\/records\/\{[^}]+\}\/file$|labels\/.*\.pdf$)/;

/** Product part of the agent access: POST paths that check `If-Match` like a PATCH (they write a new version of what was read). */
export const AGENT_IF_MATCH_PATHS = /^\/labels\/(ingredients|recipes|labels)\/\{id\}\/(versions|refresh|archive|release)$/;

/**
 * Modules whose data needs the second factor, and built-in roles that always need it. Admins must set one up (they can
 * export everything); a product with sensitive data (finance, health) lists those modules here.
 */
export const MFA_MODULES: Module[] = [];
const MFA_ROLES = ['admin'];

/** Whether these grants oblige the user to set up a second factor: write access to an MFA module, or an MFA role. */
export const mfaRequired = (grants: Grant[]) => grants.some((g) => MFA_ROLES.includes(g.builtinKey ?? '') || MFA_MODULES.some((m) => g.permissions[m] === 'write'));

const STEP_UP_MS = 10 * 60_000;
/**
 * Critical actions need a TOTP confirmation from the last ten minutes. API tokens are exempt: they carry no second factor
 * and are themselves created under step-up.
 */
export function requireStepUp(actor: Actor) {
  if (!actor.mfa) return;
  if (!actor.mfa.enrolled) throw new Problem(403, 'totp-required', 'Dafür brauchst Du die Anmeldung mit zweitem Faktor.', 'Richte sie unter Einstellungen → Sicherheit ein.');
  if (!actor.mfa.at || Date.now() - actor.mfa.at.getTime() > STEP_UP_MS) {
    throw new Problem(403, 'step-up-required', actor.mfa.oidc ? 'Bitte melde Dich kurz neu beim Organisations-Konto an.' : 'Bitte bestätige mit Deinem Code aus der Authenticator-App.', 'Für diese Aktion muss die letzte Bestätigung jünger als zehn Minuten sein.', actor.mfa.oidc ? { via: 'oidc' } : undefined);
  }
}

const rank: Record<Level, number> = { none: 0, read: 1, write: 2 };

export function level(actor: Actor, module: Module): Level {
  let best: Level = 'none';
  for (const g of actor.grants) {
    const l = g.permissions[module] ?? 'none';
    if (rank[l] > rank[best]) best = l;
  }
  return best;
}

export const can = (actor: Actor, module: Module, need: Exclude<Level, 'none'>) => rank[level(actor, module)] >= rank[need];

export function requirePermission(actor: Actor, module: Module, need: Exclude<Level, 'none'>) {
  if (!can(actor, module, need)) throw forbidden(`${module}:${need}`);
  // Checked on every request, not only at sign-in: sensitive data stays closed until a second factor is set up.
  if (actor.mfa?.required && !actor.mfa.enrolled && MFA_MODULES.includes(module)) {
    throw new Problem(403, 'totp-required', 'Richte zuerst die Anmeldung mit zweitem Faktor ein.', 'Für diese Daten ist sie Pflicht (Einstellungen → Sicherheit).');
  }
}

/** A field is hidden only if every grant that can read the module hides it. */
export function restrictedFields(actor: Actor, module: Module = 'persons'): Set<string> {
  const readers = actor.grants.filter((g) => rank[g.permissions[module] ?? 'none'] >= 1);
  return readers.length === 0 ? new Set<string>(RESTRICTABLE_FIELDS) : new Set<string>(RESTRICTABLE_FIELDS.filter((f) => readers.every((g) => g.restricted.includes(f))));
}

/** Account security (second factor, sessions), keys and accesses are for the person at the keyboard: never an API key. */
export function requirePerson(actor: Actor) {
  if (actor.kind !== 'user' || actor.via === 'token') throw new Problem(403, 'person-required', 'Das geht nur angemeldet im Browser, nicht mit einem API-Schlüssel oder Agenten-Token.');
}

/** A shared-device account: signed in, and every role it holds is the built-in Station role. */
export const isStation = (actor: Pick<Actor, 'kind' | 'grants'>) => actor.kind === 'user' && actor.grants.length > 0 && actor.grants.every((g) => g.builtinKey === 'station');

/** A signed-in user holding the built-in admin role. */
export const isAdmin = (actor: Actor) => actor.kind === 'user' && actor.grants.some((g) => g.builtinKey === 'admin');

export async function loadGrants(db: Db, userId: string): Promise<Grant[]> {
  const rows = await db
    .selectFrom('role_grant')
    .innerJoin('role', 'role.id', 'role_grant.role_id')
    .select(['role.id as roleId', 'role.name as roleName', 'role.builtin_key', 'role.permissions', 'role.restricted_fields'])
    .where('role_grant.user_id', '=', userId)
    .execute();
  return rows.map((r) => ({ roleId: r.roleId, roleName: r.roleName, builtinKey: r.builtin_key, permissions: r.permissions, restricted: r.restricted_fields }));
}
