import { z } from 'zod';

/** Template definitions, entry values and the server's evaluation (design.md §3). */

export const fieldKey = z.string().regex(/^[a-z][a-z0-9_]{0,39}$/, 'Kleinbuchstaben, Ziffern und _, beginnt mit einem Buchstaben.');
export const httpsUrl = z.string().trim().max(500).regex(/^https:\/\/\S+$/, 'Eine Quelle mit https://.');
export const legalBasis = z.string().trim().min(3).max(300);
/** Temperatures: −50 … 300 °C with at most one decimal. */
export const temperatureValue = z.number().min(-50).max(300);

export const limit = z
  .object({
    min: temperatureValue.optional(),
    max: temperatureValue.optional(),
    profile: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/).optional(),
    fromEquipment: z.boolean().optional(),
    basis: legalBasis.optional(),
    sourceUrl: httpsUrl.optional(),
  })
  .superRefine((l, ctx) => {
    if (l.min === undefined && l.max === undefined && !l.profile && !l.fromEquipment) ctx.addIssue({ code: 'custom', message: 'Ein Grenzwert braucht einen Wert oder ein Profil.' });
    if ((l.min !== undefined || l.max !== undefined) && (!l.basis || !l.sourceUrl)) ctx.addIssue({ code: 'custom', path: ['sourceUrl'], message: 'Ein Grenzwert braucht Rechtsgrundlage und Quelle.' });
    if (l.min !== undefined && l.max !== undefined && l.min >= l.max) ctx.addIssue({ code: 'custom', path: ['max'], message: 'Der Höchstwert muss über dem Mindestwert liegen.' });
  });
export type Limit = z.infer<typeof limit>;

/** Every value field may allow the answer "trifft nicht zu" with a reason (wave 2). */
const base = { key: fieldKey, label: z.string().trim().min(1).max(120), required: z.boolean().optional(), help: z.string().trim().max(300).optional(), allowNa: z.boolean().optional() };
/** Heading and info carry no value: never required, never "trifft nicht zu". */
const noValue = { key: fieldKey, label: z.string().trim().min(1).max(120), required: z.never().optional(), help: z.string().trim().max(300).optional(), allowNa: z.never().optional() };

export const field = z.discriminatedUnion('type', [
  z.object({ ...base, type: z.literal('temperature'), limit: limit.optional() }),
  z.object({
    ...base,
    type: z.literal('number'),
    unit: z.string().trim().min(1).max(20),
    min: z.number().optional(),
    max: z.number().optional(),
    decimals: z.union([z.literal(0), z.literal(1), z.literal(2)]).optional(),
    basis: legalBasis.optional(),
    sourceUrl: httpsUrl.optional(),
  }),
  z.object({ ...base, type: z.literal('yes_no'), expected: z.boolean().optional() }),
  z.object({
    ...base,
    type: z.literal('choice'),
    options: z.array(z.object({ key: fieldKey, label: z.string().trim().min(1).max(120), deviation: z.boolean().optional() })).max(20).optional(),
    source: z.literal('suppliers').optional(),
  }),
  z.object({ ...base, type: z.literal('text'), maxLength: z.number().int().min(1).max(2000).optional() }),
  z.object({ ...base, type: z.literal('time') }),
  z.object({ ...base, type: z.literal('date') }),
  z.object({ ...base, type: z.literal('photo') }),
  z.object({ ...base, type: z.literal('signature') }),
  /** Section title of a long checklist. */
  z.object({ ...noValue, type: z.literal('heading') }),
  /** A hint for the person capturing (text, optionally an image file of the organisation). */
  z.object({ ...noValue, type: z.literal('info'), text: z.string().trim().min(1).max(1000), imageFileId: z.uuid().optional() }),
]);
export type Field = z.infer<typeof field>;
export type ValueField = Exclude<Field, { type: 'heading' | 'info' }>;
/** Fields that take a value (everything but heading and info). */
export const isValueField = (f: Field): f is ValueField => f.type !== 'heading' && f.type !== 'info';

/** The answer "trifft nicht zu" of a field with allowNa. */
export const naValue = z.object({ na: z.literal(true), reason: z.string().trim().min(3).max(200) });
export type NaValue = z.infer<typeof naValue>;
export const isNa = (v: unknown): v is NaValue => typeof v === 'object' && v !== null && (v as { na?: unknown }).na === true;

export const rule = z.object({
  type: z.literal('max_duration'),
  from: fieldKey,
  to: fieldKey,
  minutes: z.number().int().min(1).max(1440),
  label: z.string().trim().min(1).max(120),
  basis: legalBasis,
  sourceUrl: httpsUrl,
});
export type Rule = z.infer<typeof rule>;

export const correctiveActionSuggestion = z.object({ key: fieldKey, label: z.string().trim().min(1).max(200) });

export const templateDefinition = z
  .object({
    schema: z.literal(1),
    fields: z.array(field).min(1).max(60),
    rules: z.array(rule).max(3).default([]),
    correctiveActions: z.array(correctiveActionSuggestion).max(12).default([]),
    legalBasis,
    sourceUrl: httpsUrl,
    intro: z.string().trim().max(300).optional(),
    /** A deviation needs a photo with the corrective action (correctiveAction.photoFileId). */
    photoOnDeviation: z.boolean().optional(),
    /** Only templates of category 'audit' (checked where the category is known): failed lines become findings. */
    findings: z.boolean().optional(),
  })
  .superRefine((d, ctx) => {
    if (!d.fields.some(isValueField)) ctx.addIssue({ code: 'custom', path: ['fields'], message: 'Eine Vorlage braucht mindestens ein Feld mit einer Eingabe.' });
    const keys = new Set<string>();
    d.fields.forEach((f, i) => {
      if (keys.has(f.key)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'key'], message: `Das Feld ${f.key} gibt es zweimal.` });
      keys.add(f.key);
      if (f.type === 'number' && (f.min !== undefined || f.max !== undefined) && (!f.basis || !f.sourceUrl)) ctx.addIssue({ code: 'custom', path: ['fields', i, 'sourceUrl'], message: 'Ein Grenzwert braucht Rechtsgrundlage und Quelle.' });
      if (f.type === 'number' && f.min !== undefined && f.max !== undefined && f.min >= f.max) ctx.addIssue({ code: 'custom', path: ['fields', i, 'max'], message: 'Der Höchstwert muss über dem Mindestwert liegen.' });
      if (f.type === 'choice' && !f.source && !f.options?.length) ctx.addIssue({ code: 'custom', path: ['fields', i, 'options'], message: 'Eine Auswahl braucht Optionen oder die Lieferantenliste.' });
    });
    const times = new Set(d.fields.filter((f) => f.type === 'time').map((f) => f.key));
    d.rules.forEach((r, i) => {
      if (!times.has(r.from)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'from'], message: 'Die Regel braucht ein Uhrzeitfeld als Beginn.' });
      if (!times.has(r.to)) ctx.addIssue({ code: 'custom', path: ['rules', i, 'to'], message: 'Die Regel braucht ein Uhrzeitfeld als Ende.' });
    });
    const actions = new Set<string>();
    d.correctiveActions.forEach((a, i) => {
      if (actions.has(a.key)) ctx.addIssue({ code: 'custom', path: ['correctiveActions', i, 'key'], message: `Die Maßnahme ${a.key} gibt es zweimal.` });
      actions.add(a.key);
    });
  });
export type TemplateDefinition = z.infer<typeof templateDefinition>;

/** A supplier picked in a goods-in check: the id and a snapshot of the name. */
export const supplierRef = z.object({ id: z.uuid(), name: z.string().min(1).max(200) });
/** Entry values keyed by field key; their type is checked against the definition by the engine. */
export const entryValues = z.record(fieldKey, z.union([z.number(), z.boolean(), z.string().max(2000), supplierRef, naValue]));
export type EntryValues = z.infer<typeof entryValues>;

export const correctiveAction = z
  .object({ key: fieldKey.optional(), text: z.string().trim().min(1).max(1000).optional(), photoFileId: z.uuid().optional() })
  .refine((a) => a.key || a.text, 'Wähle eine Maßnahme oder beschreibe, was Du getan hast.');
/** As stored on the entry: the text is always set (from the suggestion's label if only a key was sent). */
export type StoredCorrectiveAction = { key?: string; text: string; photoFileId?: string };

/** One judged limit: a field against its range, or a duration rule. */
export const evaluationCheck = z.object({
  field: z.string(),
  rule: z.literal('max_duration').optional(),
  label: z.string(),
  ok: z.boolean(),
  value: z.union([z.number(), z.boolean(), z.string(), z.null()]),
  min: z.number().nullable(),
  max: z.number().nullable(),
  expected: z.union([z.boolean(), z.null()]).optional(),
  unit: z.string().nullable(),
  profile: z.string().nullable(),
  profileVersion: z.number().nullable(),
  basis: z.string().nullable(),
  sourceUrl: z.string().nullable(),
});
export type EvaluationCheck = z.infer<typeof evaluationCheck>;

export const evaluation = z.object({
  outcome: z.enum(['ok', 'deviation']),
  checks: z.array(evaluationCheck),
  missingRequired: z.array(z.string()),
  /** Field keys answered "trifft nicht zu" (no check line). Absent on entries of haccp-core. */
  notApplicable: z.array(z.string()).optional(),
});
export type Evaluation = z.infer<typeof evaluation>;

/** A limit as applied to one field (after profile and equipment precedence). */
export const resolvedLimit = z.object({
  field: z.string(),
  min: z.number().nullable(),
  max: z.number().nullable(),
  unit: z.string(),
  profile: z.string().nullable(),
  profileVersion: z.number().nullable(),
  profileLabel: z.string().nullable(),
  basis: z.string(),
  sourceUrl: z.string(),
});
export type ResolvedLimit = z.infer<typeof resolvedLimit>;
