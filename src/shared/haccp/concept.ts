import { z } from 'zod';

/** Structured HACCP concept (VO (EG) 852/2004 Art. 5; lane L5). First version by L0. */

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
    for (const k of ['criticalLimit', 'monitoring', 'correctiveAction'] as const) if (!s[k]) ctx.addIssue({ code: 'custom', path: [k], message: 'Ein CCP braucht Grenzwert, Überwachung und Korrekturmaßnahme.' });
  });
export type ConceptStep = z.infer<typeof conceptStep>;

export const conceptVersion = z.object({
  id: z.uuid(),
  version: z.number(),
  status: z.enum(['draft', 'released']),
  scopeNote: z.string().nullable(),
  changeNote: z.string().nullable(),
  validFrom: z.string().nullable(),
  releasedAt: z.string().nullable(),
  releasedBy: z.string().nullable(),
  steps: z.array(conceptStep.and(z.object({ id: z.uuid(), position: z.number() }))),
  updatedAt: z.string(),
});
export const conceptOverview = z.object({
  current: conceptVersion.nullable(),
  draft: conceptVersion.nullable(),
  versions: z.array(z.object({ id: z.uuid(), version: z.number(), status: z.enum(['draft', 'released']), validFrom: z.string().nullable(), releasedAt: z.string().nullable() })),
});
export const conceptDraftCreate = z.object({ from: z.enum(['current', 'starter']) });
export const conceptDraftSave = z.object({ scopeNote: z.string().trim().max(4000).nullish(), changeNote: z.string().trim().max(500).nullish(), steps: z.array(conceptStep).max(200) });
export const conceptRelease = z.object({ validFrom: z.iso.date() });
