import { z } from 'zod';

/** Structured HACCP concept (VO (EG) 852/2004 Art. 5; lane L5). */

export const conceptStep = z
  .object({
    processStep: z.string().trim().min(1).max(200),
    hazard: z.string().trim().min(1).max(500),
    hazardKind: z.enum(['biological', 'chemical', 'physical', 'allergen']),
    controlMeasure: z.string().trim().min(1).max(1000),
    classification: z.enum(['PRP', 'oPRP', 'CCP']),
    criticalLimit: z.string().trim().max(300).nullish(),
    monitoring: z.string().trim().max(500).nullish(),
    correctiveAction: z.string().trim().max(500).nullish(),
    verification: z.string().trim().max(500).nullish(),
    responsible: z.string().trim().max(120).nullish(),
    templateId: z.uuid().nullish(),
  })
  .superRefine((s, ctx) => {
    if (s.classification !== 'CCP') return;
    const label = { criticalLimit: 'Grenzwert', monitoring: 'Überwachung', correctiveAction: 'Korrekturmaßnahme' } as const;
    for (const k of ['criticalLimit', 'monitoring', 'correctiveAction'] as const) if (!s[k]) ctx.addIssue({ code: 'custom', path: [k], message: `${s.processStep}: Ein CCP braucht ${label[k]}.` });
  });
export type ConceptStep = z.infer<typeof conceptStep>;

export const conceptStepOut = conceptStep.and(z.object({ id: z.uuid(), position: z.number(), templateName: z.string().nullable() }));
export type ConceptStepOut = z.infer<typeof conceptStepOut>;

export const conceptVersion = z.object({
  id: z.uuid(),
  version: z.number(),
  status: z.enum(['draft', 'released']),
  scopeNote: z.string().nullable(),
  changeNote: z.string().nullable(),
  validFrom: z.string().nullable(),
  releasedAt: z.string().nullable(),
  /** Name of the person who released it. */
  releasedBy: z.string().nullable(),
  steps: z.array(conceptStepOut),
  updatedAt: z.string(),
  /** Send as If-Match when saving the draft. */
  etag: z.string(),
});
export type ConceptVersion = z.infer<typeof conceptVersion>;
export const conceptVersionSummary = z.object({ id: z.uuid(), version: z.number(), status: z.enum(['draft', 'released']), validFrom: z.string().nullable(), validUntil: z.string().nullable(), releasedAt: z.string().nullable(), releasedBy: z.string().nullable(), changeNote: z.string().nullable() });
export const conceptOverview = z.object({
  current: conceptVersion.nullable(),
  draft: conceptVersion.nullable(),
  versions: z.array(conceptVersionSummary),
  /** Active check templates a step can link to. */
  templates: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Whether a starter for the business type exists. */
  starterAvailable: z.boolean(),
});
export type ConceptOverview = z.infer<typeof conceptOverview>;
/** `empty` starts without steps, for a business type without a starter. */
export const conceptDraftCreate = z.object({ from: z.enum(['current', 'starter', 'empty']) });
export const conceptDraftSave = z.object({ scopeNote: z.string().trim().max(4000).nullish(), changeNote: z.string().trim().max(500).nullish(), steps: z.array(conceptStep).max(200) });
export type ConceptDraftSave = z.input<typeof conceptDraftSave>;
export const conceptRelease = z.object({ validFrom: z.iso.date() });
