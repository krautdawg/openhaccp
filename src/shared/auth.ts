import { z } from 'zod';

export const email = z.preprocess(
  (v) => (typeof v === 'string' ? v.trim().toLowerCase() : v),
  z.email('Bitte gib eine gültige E-Mail-Adresse an.').max(254),
);

export const loginBody = z.object({ email, password: z.string().min(1).max(128) });

export const setupBody = z.object({
  organizationName: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(200),
  name: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(120),
  email,
  password: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});

export const levelSchema = z.enum(['none', 'read', 'write']);

export const me = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  organization: z.object({ id: z.uuid(), name: z.string(), isDemo: z.boolean() }),
  /** Effective level per module, so the UI can hide what the user may not use. The API enforces it regardless. */
  permissions: z.record(z.string(), levelSchema),
  roles: z.array(z.string()),
  /** Person fields the user's roles hide (birth_date, email, …); the UI leaves them out, the API enforces it. */
  restricted: z.array(z.string()).default([]),
  /** Second factor: required for MFA modules (policy.ts); enrolled once set up. */
  /** enrolled: TOTP set up, or (oidc) this session's identity provider proved MFA; totp: TOTP set up */
  mfa: z.object({ required: z.boolean(), enrolled: z.boolean(), oidc: z.boolean().optional(), totp: z.boolean().optional(), passkey: z.boolean().optional() }),
  /** order and hidden sections of the overview (empty order = default) */
  overviewLayout: z.object({ order: z.array(z.string()), hidden: z.array(z.string()) }).default({ order: [], hidden: [] }),
  /** The team person linked to this account: entries are recorded as this person. null = cannot record yet. */
  staffPersonId: z.uuid().nullable().default(null),
  /** A shared-device account (only the Station role): the app shows Heute and Allergene only. */
  station: z.boolean().default(false),
  /** Wave 2: the linked person's capture language, or null (German). */
  staffLanguage: z.enum(['de', 'en', 'tr', 'pl', 'ro', 'uk', 'ar']).nullable().default(null),
  /** Wave 2: site and languages of a station account; null for every other account or a station without profile. */
  /** suite-landing-mcp-english: the interface language this account chose (null = none; the request decides). */
  uiLanguage: z.enum(['de', 'en']).nullable().default(null),
  stationProfile: z.object({ siteId: z.uuid(), defaultLanguage: z.enum(['de', 'en', 'tr', 'pl', 'ro', 'uk', 'ar']), languages: z.array(z.enum(['de', 'en', 'tr', 'pl', 'ro', 'uk', 'ar'])) }).nullable().default(null),
});

/** Answer of a password login when the account uses TOTP: no session yet, only a short-lived ticket. */
export const loginTicket = z.object({ totpRequired: z.literal(true), ticket: z.string() });
/** A six-digit code, or a recovery code in any case, with or without dashes (normalised to "abcd-efgh-jkmn"). */
export const totpCode = z
  .string()
  .trim()
  .transform((v) => (/^\d{6}$/.test(v) ? v : v.toLowerCase().replace(/[^a-z0-9]/g, '').replace(/^(.{4})(.{4})(.{4})$/, '$1-$2-$3')))
  .pipe(z.string().regex(/^(\d{6}|[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4})$/, 'Sechs Ziffern aus der App oder ein Wiederherstellungscode.'));

export const acceptInviteBody = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});
export const passwordForgotBody = z.object({ email });
export const passwordResetBody = acceptInviteBody;
export const passwordChangeBody = z.object({
  currentPassword: z.string().min(1, 'Bitte gib Dein bisheriges Passwort ein.').max(128),
  newPassword: z.string().min(12, 'Mindestens 12 Zeichen.').max(128, 'Höchstens 128 Zeichen.'),
});
export type Me = z.infer<typeof me>;

/** Sections of the overview a user can order and hide. A product adds its own. */
export const OVERVIEW_SECTIONS = { steps: 'Jetzt dran', tasks: 'Deine Aufgaben', figures: 'Stand heute' } as const;
export type OverviewSection = keyof typeof OVERVIEW_SECTIONS;
const sectionKey = z.enum(Object.keys(OVERVIEW_SECTIONS) as [OverviewSection, ...OverviewSection[]]);
export const overviewLayout = z.object({ order: z.array(sectionKey).max(20), hidden: z.array(sectionKey).max(20) });
export type OverviewLayout = z.infer<typeof overviewLayout>;

/** Waiting work for the overview and the rail. null = the user may not see that module. */
export const overviewCounts = z.object({
  persons: z.number().int().nullable(),
  myTasks: z.number().int(),
  openTasks: z.number().int(),
  setup: z.object({
    mfa: z.boolean().nullable(),
    orgDetails: z.boolean(),
    persons: z.boolean().nullable(),
    users: z.boolean().nullable(),
    /** The onboarding wizard is finished; null without write access to the plan. */
    haccp: z.boolean().nullable().default(null),
  }),
  /** Open dues of today; null without read access to checks. */
  openDues: z.number().int().nullable().default(null),
  /** Missed dues of the last 7 days; null without read access to checks. */
  missedDues: z.number().int().nullable().default(null),
  /** Open deviations; null without read access to deviations. */
  openDeviations: z.number().int().nullable().default(null),
  /** Active staff with a record due within 30 days, overdue or missing; null without read access to staff. */
  staffDue: z.number().int().nullable().default(null),
  /** Wave 2: open and overdue findings (null without read access to deviations), open sensor alarms (null without plan). */
  openFindings: z.number().int().nullable().default(null),
  overdueFindings: z.number().int().nullable().default(null),
  sensorAlarms: z.number().int().nullable().default(null),
  /** Released food labels whose recipe or an ingredient has a newer version; null without read access to labels. */
  outdatedLabels: z.number().int().nullable().default(null),
});
export type OverviewCounts = z.infer<typeof overviewCounts>;
