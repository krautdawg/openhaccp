import { z } from 'zod';

/** Status of a person's extended police certificate (§ 72a SGB VIII). */
export const CHECK_STATUSES = ['missing', 'overdue', 'entry', 'due', 'valid'] as const;
export type CheckStatus = (typeof CHECK_STATUSES)[number];
export const CHECK_STATUS_LABEL: Record<CheckStatus, string> = { missing: 'Fehlt', overdue: 'Abgelaufen', entry: 'Eintrag vorhanden', due: 'Bald fällig', valid: 'Gültig' };
/** A check falls due this many months before its due date. */
export const DUE_SOON_MONTHS = 3;

/** Only these fields are stored (§ 72a (5) SGB VIII): no copy and no content of the certificate. */
export const policeCheckInput = z.object({
  inspectedOn: z.iso.date(),
  issuedOn: z.iso.date(),
  inspectedBy: z.string().trim().min(1, 'Pflichtfeld.').max(120),
  relevantEntry: z.boolean(),
  /** Defaults to the issue date plus the club's validity. */
  validUntil: z.iso.date().nullish(),
  note: z.string().trim().max(500).nullish(),
});

export const policeCheck = z.object({
  id: z.uuid(),
  inspectedOn: z.string(),
  issuedOn: z.string(),
  inspectedBy: z.string(),
  relevantEntry: z.boolean(),
  validUntil: z.string(),
  note: z.string().nullable(),
  createdAt: z.string(),
});
export type PoliceCheck = z.infer<typeof policeCheck>;

export const memberPoliceChecks = z.object({
  /** null: not required and nothing recorded. */
  status: z.enum(CHECK_STATUSES).nullable(),
  requiredBy: z.array(z.string()),
  records: z.array(policeCheck),
  validYears: z.number().int(),
});
export type MemberPoliceChecks = z.infer<typeof memberPoliceChecks>;

export const policeCheckRow = z.object({
  personId: z.uuid(),
  memberId: z.uuid().nullable(),
  name: z.string(),
  requiredBy: z.array(z.string()),
  status: z.enum(CHECK_STATUSES),
  inspectedOn: z.string().nullable(),
  validUntil: z.string().nullable(),
});
export type PoliceCheckRow = z.infer<typeof policeCheckRow>;

export const policeCheckSettings = z.object({ validYears: z.number().int().min(1).max(10) });
