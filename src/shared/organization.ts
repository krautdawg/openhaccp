import { isValidBic, isValidCreditorId, isValidIban, normalizeIban } from './iban.ts';
import { z } from 'zod';

export const MANDATE_SIGNATURE = ['off', 'optional', 'required'] as const;

export const organization = z.object({
  id: z.uuid(),
  /** send back as If-Match when changing (412 when someone changed it meanwhile) */
  version: z.string(),
  name: z.string(),
  timeZone: z.string(),
  isDemo: z.boolean(),
  memberNumberPattern: z.string(),
  noticeWeeks: z.number(),
  exitAt: z.enum(['any_day', 'month_end', 'quarter_end', 'half_year_end', 'year_end']),
  /** reasons offered in the termination sheet */
  exitReasons: z.array(z.string()),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  email: z.string().nullable(),
  iban: z.string().nullable(),
  bic: z.string().nullable(),
  bankName: z.string().nullable(),
  invoiceNumberPattern: z.string(),
  cancellationNumberPattern: z.string(),
  paymentTermsDays: z.number(),
  dunningLevels: z.array(z.object({ level: z.number(), label: z.string(), days: z.number(), feeCents: z.number() })),
  creditorId: z.string().nullable(),
  prenotificationDays: z.number(),
  remittanceTemplate: z.string(),
  birthdayGreetings: z.enum(['off', 'round', 'all']),
  anniversaryGreetings: z.boolean(),
  portalMagicLink: z.boolean(),
  invoiceCoverTemplate: z.string().nullable(),
  invoiceClosingTemplate: z.string().nullable(),
  portalFeatures: z.record(z.string(), z.boolean()),
  mailFromName: z.string().nullable(),
  mailFromAddress: z.string().nullable(),
  mailReplyTo: z.string().nullable(),
  mailPerMinute: z.number(),
  mailPausedReason: z.string().nullable(),
  electronicMandatesAgreed: z.boolean(),
  /** drawn signature for the SEPA mandate in the online application */
  mandateSignature: z.enum(MANDATE_SIGNATURE),
  joinRule: z.enum(['application_date', 'acceptance_date', 'month_first', 'next_month_first']),
  vatId: z.string().nullable(),
  taxNumber: z.string().nullable(),
  registerNumber: z.string().nullable(),
  smallBusiness: z.boolean(),
  einvoiceContactName: z.string().nullable(),
  einvoiceContactPhone: z.string().nullable(),
  /** club colours as #rrggbb; null = OpenVerein default */
  brandPrimary: z.string().nullable(),
  brandSecondary: z.string().nullable(),
  /** shown instead of "OpenVerein" on sign-in pages, in the portal and in window titles; null = club name */
  portalName: z.string().nullable(),
  hasLogo: z.boolean(),
});
export type Organization = z.infer<typeof organization>;

// Absent keys must stay absent (undefined): a PATCH of one field may not clear the others.
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v === undefined ? undefined : v || null));
const numberPattern = z.string().trim().min(1).max(40).refine((p) => /\{seq(:\d)?\}/.test(p) && !/\{(?!seq(:\d)?\}|YYYY\})/.test(p), 'Das Muster braucht {seq} oder {seq:4}; erlaubt ist außerdem {YYYY}.');

/** WCAG contrast ratio of two #rrggbb colours (1–21). */
export function contrast(a: string, b: string) {
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}
/** Muted rail text (--rail-ink-muted, the darkest text on the rail) and white on the action colour (--accent-ink) must stay readable. */
export const BRAND_INK = { primary: '#a9bdd2', secondary: '#ffffff' } as const;
const brandColor = (ink: string) =>
  z.string().trim().toLowerCase().regex(/^#[0-9a-f]{6}$/, 'Format: #rrggbb.').refine((c) => contrast(c, ink) >= 4.5, 'Zu hell: Helle Schrift darauf wäre schlecht lesbar. Wähle eine dunklere Farbe.').nullable().optional();

export const organizationPatch = z.object({
  name: z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(200).optional(),
  memberNumberPattern: numberPattern.optional(),
  noticeWeeks: z.number().int().min(0).max(104).optional(),
  exitAt: z.enum(['any_day', 'month_end', 'quarter_end', 'half_year_end', 'year_end']).optional(),
  exitReasons: z.array(z.string().trim().min(1).max(200)).max(30).optional(),
  street: optText(200),
  postalCode: optText(20),
  city: optText(100),
  email: z.email('Bitte eine gültige E-Mail-Adresse angeben.').max(254).nullish().or(z.literal('').transform(() => null)).optional(),
  iban: z.string().trim().max(42).nullish().transform((v) => (v ? normalizeIban(v) : v === '' ? null : v)).refine((v) => !v || isValidIban(v), 'Diese IBAN ist nicht gültig (Prüfziffer).').optional(),
  bic: z.preprocess((v) => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : v), z.string().max(11).nullish().transform((v) => (v === '' ? null : v)).refine((v) => !v || isValidBic(v), 'Diese BIC ist nicht gültig.')).optional(),
  bankName: optText(100),
  invoiceNumberPattern: numberPattern.optional(),
  cancellationNumberPattern: numberPattern.optional(),
  paymentTermsDays: z.number().int().min(0).max(120).optional(),
  prenotificationDays: z.number().int().min(1).max(60).optional(),
  portalFeatures: z.record(z.string(), z.boolean()).refine((v) => Object.keys(v).every((k) => k in PORTAL_FEATURES), 'Unbekannte Portalfunktion.').optional(),
  invoiceCoverTemplate: z.string().trim().max(2000).nullish().transform((v) => v || null).optional(),
  invoiceClosingTemplate: z.string().trim().max(2000).nullish().transform((v) => v || null).optional(),
  birthdayGreetings: z.enum(['off', 'round', 'all']).optional(),
  anniversaryGreetings: z.boolean().optional(),
  portalMagicLink: z.boolean().optional(),
  remittanceTemplate: z.string().trim().min(1).max(140).refine((t) => [...t.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].every((m) => m[1]! in REMITTANCE_PLACEHOLDERS), 'Unbekannter Platzhalter. Erlaubt: {{rechnungsnummer}}, {{mitgliedsnummer}}, {{zeitraum}}, {{verein}}.').optional(),
  mailFromName: optText(100),
  mailFromAddress: z.email('Bitte eine gültige E-Mail-Adresse angeben.').max(254).nullish().or(z.literal('').transform(() => null)).optional(),
  mailPerMinute: z.number().int().min(1).max(1000).optional(),
  electronicMandatesAgreed: z.boolean().optional(),
  mandateSignature: z.enum(MANDATE_SIGNATURE).optional(),
  joinRule: z.enum(['application_date', 'acceptance_date', 'month_first', 'next_month_first']).optional(),
  vatId: z.preprocess((v) => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : v), z.string().regex(/^[A-Z]{2}[A-Z0-9]{2,13}$/, 'Format: Länderkürzel und Nummer, z. B. DE123456789.').nullish().or(z.literal('').transform(() => null))).optional(),
  taxNumber: optText(30),
  registerNumber: optText(100),
  smallBusiness: z.boolean().optional(),
  einvoiceContactName: optText(100),
  einvoiceContactPhone: optText(40),
  brandPrimary: brandColor(BRAND_INK.primary),
  brandSecondary: brandColor(BRAND_INK.secondary),
  portalName: optText(60),
  mailReplyTo: z.email('Bitte eine gültige E-Mail-Adresse angeben.').max(254).nullish().or(z.literal('').transform(() => null)).optional(),
  creditorId: z.preprocess((v) => (typeof v === 'string' ? v.replace(/\s+/g, '').toUpperCase() : v), z.string().max(35).nullish().transform((v) => (v === '' ? null : v)).refine((v) => !v || isValidCreditorId(v), 'Diese Gläubiger-ID ist nicht gültig (Prüfziffer).')).optional(),
  dunningLevels: z
    .array(z.object({ level: z.number().int().min(1).max(9), label: z.string().trim().min(1).max(60), days: z.number().int().min(1).max(365), feeCents: z.number().int().min(0).max(10_000) }))
    .max(5)
    .refine((ls) => ls.every((l, i) => i === 0 || (l.level > ls[i - 1]!.level && l.days > ls[i - 1]!.days)), 'Stufen aufsteigend nummerieren, jede Stufe mit mehr Tagen als die vorige.')
    .optional(),
});

/** Placeholders of the SEPA remittance text (Verwendungszweck); the bank shows at most 140 characters. */
export const REMITTANCE_PLACEHOLDERS = { rechnungsnummer: 'Rechnungsnummer', mitgliedsnummer: 'Mitgliedsnummer', zeitraum: 'Beitragszeitraum, z. B. 01.01.2026–31.12.2026', verein: 'Name des Vereins' } as const;

export function fillRemittance(template: string, values: Partial<Record<keyof typeof REMITTANCE_PLACEHOLDERS, string>>) {
  return template.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k: string) => values[k as keyof typeof REMITTANCE_PLACEHOLDERS] ?? '').replace(/\s+/g, ' ').trim();
}

/** Member portal functions the club can switch off; each group can allow or deny one for its members. */
export const PORTAL_FEATURES = {
  profile: 'Eigene Daten ändern',
  profilePage: 'Profil pflegen',
  bank: 'Bankverbindung ändern',
  invoices: 'Rechnungen ansehen',
  mandate: 'Lastschriftmandat anzeigen',
  documents: 'Dokumente ansehen',
  expenses: 'Auslagen einreichen',
  events: 'Termine ansehen',
  agents: 'Agenten-Tokens',
  resignation: 'Kündigen',
  contact: 'Kontakt zum Verein anzeigen',
  directory: 'Mitgliederverzeichnis',
} as const;
export type PortalFeature = keyof typeof PORTAL_FEATURES;
export const PORTAL_FEATURE_KEYS = Object.keys(PORTAL_FEATURES) as [PortalFeature, ...PortalFeature[]];
/** The club setting when it has never been touched. On by default, except agent tokens (portal access for an AI agent) and the member directory (shows members to each other): both stay off until the club turns them on. */
export const PORTAL_FEATURE_DEFAULTS: Record<PortalFeature, boolean> = { profile: true, profilePage: true, bank: true, invoices: true, mandate: true, documents: true, expenses: true, events: true, agents: false, resignation: true, contact: true, directory: false };
export const portalFeatures = z.object(Object.fromEntries(PORTAL_FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<PortalFeature, z.ZodBoolean>);
export const portalOverrides = z.partialRecord(z.enum(PORTAL_FEATURE_KEYS), z.enum(['allow', 'deny']));

/** A member gets a function if one of their current groups allows it and none denies it; otherwise the club setting, and failing that the default. */
export function resolvePortalFeatures(club: Partial<Record<string, boolean>>, groups: Partial<Record<string, string>>[]): Record<PortalFeature, boolean> {
  // The profile page used to hang on `profile`: where `profilePage` was never stored, the old switch still decides.
  const get = <T,>(o: Partial<Record<string, T>>, k: PortalFeature) => o[k] ?? (k === 'profilePage' ? o.profile : undefined);
  return Object.fromEntries(PORTAL_FEATURE_KEYS.map((k) => [k, groups.some((g) => get(g, k) === 'deny') ? false : groups.some((g) => get(g, k) === 'allow') || (get(club, k) ?? PORTAL_FEATURE_DEFAULTS[k])])) as Record<PortalFeature, boolean>;
}
