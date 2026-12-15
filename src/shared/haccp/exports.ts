import { z } from 'zod';
import { UI_LANGS } from '../lang.ts';
import { chainVerification } from './record.ts';

/** Inspector exports: PDF, CSV, time-limited read-only links (lane L6). First version by L0. */

const day = z.iso.date();
const MAX_DAYS = 366;
const span = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000 + 1;

export const inspectionExportRequest = z
  .object({
    from: day.describe('Day YYYY-MM-DD, at most 366 days before to'),
    to: day.describe('Day YYYY-MM-DD'),
    templateIds: z.array(z.uuid()).max(200).optional(),
    includeStaff: z.boolean().default(true),
    includeAllergens: z.boolean().default(false),
    includeConcept: z.boolean().default(false),
    /** null or missing = every site, one section per site. */
    siteId: z.uuid().nullish(),
    /** Language of the PDF: German unless English is asked for (the record is for the food inspector). */
    language: z.enum(UI_LANGS).optional(),
  })
  .refine((r) => r.to >= r.from && span(r.from, r.to) <= MAX_DAYS, { path: ['to'], message: 'Höchstens 366 Tage, Ende nicht vor dem Beginn.' });

/** The templates an export can cover, for the export form (readers need no plan right). */
export const exportTemplateList = z.array(z.object({ id: z.uuid(), name: z.string(), category: z.string(), archived: z.boolean() }));
/** Sites an export can be limited to, and the units of each template for the paper form. */
export const exportSiteList = z.array(z.object({ id: z.uuid(), name: z.string(), archived: z.boolean() }));
export const exportUnitList = z.array(z.object({ id: z.uuid(), name: z.string(), siteId: z.uuid(), templateIds: z.array(z.uuid()) }));

/** `language` sets the column heads; missing = the requester's language. The rows stay as they are for programs. */
export const csvExportQuery = z.object({ from: day, to: day, templateIds: z.string().max(4000).optional(), siteId: z.uuid().optional(), language: z.enum(UI_LANGS).optional() });

export const inspectorLink = z.object({
  id: z.uuid(),
  label: z.string(),
  from: z.string(),
  to: z.string(),
  templateIds: z.array(z.uuid()).nullable(),
  includeStaff: z.boolean(),
  siteId: z.uuid().nullable(),
  siteName: z.string().nullable(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  useCount: z.number(),
  lastUsedAt: z.string().nullable(),
  createdAt: z.string(),
});
export const inspectorLinkList = z.array(inspectorLink);
export const inspectorLinkCreate = z
  .object({
    label: z.string().trim().min(1).max(120),
    from: day,
    to: day,
    templateIds: z.array(z.uuid()).max(200).optional(),
    includeStaff: z.boolean().default(true),
    validDays: z.number().int().min(1).max(30),
    siteId: z.uuid().nullish(),
    /** Language of the PDF: German unless English is asked for (the record is for the food inspector). */
    language: z.enum(UI_LANGS).optional(),
  })
  .refine((r) => r.to >= r.from && span(r.from, r.to) <= MAX_DAYS, { path: ['to'], message: 'Höchstens 366 Tage, Ende nicht vor dem Beginn.' });
/** The token is shown once; only its hash is stored. */
export const inspectorLinkCreated = z.object({ link: inspectorLink, token: z.string(), url: z.string() });

export const inspectionView = z.object({
  organization: z.object({ name: z.string(), address: z.string().nullable(), businessType: z.string().nullable() }),
  label: z.string(),
  from: z.string(),
  to: z.string(),
  expiresAt: z.string(),
  /** The one site of the link, or null for every site. */
  site: z.string().nullable(),
  templates: z.array(z.object({ id: z.uuid(), name: z.string(), legalBasis: z.string(), sourceUrl: z.string(), entries: z.number(), deviations: z.number(), missed: z.number() })),
  entries: z.array(z.object({
    seq: z.number(), performedAt: z.string(), templateId: z.uuid(), site: z.string(), equipmentName: z.string().nullable(), values: z.string(), outcome: z.enum(['ok', 'deviation']), late: z.boolean(), corrected: z.boolean(), performer: z.string(), correctiveAction: z.string().nullable(),
    note: z.string().nullable(),
    /** "offline erfasst", "Fühler", "Gerätezeit weicht ab (+5 min)", "einmalig angesetzt", "verschoben (…)". */
    marks: z.array(z.string()),
  })),
  deviations: z.array(z.object({ id: z.uuid(), detectedAt: z.string(), summary: z.string(), correctiveAction: z.string(), status: z.enum(['open', 'closed']), closeNote: z.string().nullable() })),
  incidents: z.array(z.object({ id: z.uuid(), detectedAt: z.string(), site: z.string(), kind: z.string(), description: z.string(), correctiveAction: z.string(), followUp: z.string(), closed: z.string() })),
  findings: z.array(z.object({ id: z.uuid(), title: z.string(), site: z.string(), foundAt: z.string(), responsible: z.string().nullable(), dueOn: z.string().nullable(), state: z.string() })),
  sensorAlarms: z.array(z.object({ id: z.uuid(), source: z.string(), site: z.string(), kind: z.string(), since: z.string(), peak: z.string().nullable(), end: z.string() })),
  staff: z.array(z.object({ name: z.string(), records: z.array(z.object({ kind: z.string(), doneOn: z.string().nullable(), state: z.string() })) })).nullable(),
  chain: chainVerification,
});

// ---------- Wave 2 schema names (lane W6 fills the routes) ----------

/** Printable empty form of one template for 1..31 days. */
export const blankFormQuery = z.object({ templateId: z.uuid(), equipmentIds: z.string().max(4000).optional(), siteId: z.uuid().optional(), from: z.iso.date(), days: z.coerce.number().int().min(1).max(31), language: z.enum(UI_LANGS).optional() });
