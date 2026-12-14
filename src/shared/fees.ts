import { z } from 'zod';
import { SPHERES } from './ledger.ts';

export const cents = z.number().int().min(0).max(100_000_000);
const isoDate = z.iso.date('Bitte ein Datum im Format JJJJ-MM-TT angeben.');

export const PAYMENT_METHODS = ['none', 'direct_debit', 'transfer', 'cash'] as const;
export const PAYMENT_METHOD_LABEL: Record<(typeof PAYMENT_METHODS)[number], string> = { none: 'Nicht festgelegt', direct_debit: 'Lastschrift', transfer: 'Überweisung', cash: 'Bar' };

export const INTERVAL_LABEL = (n: number | null) =>
  n === null ? 'einmalig' : ({ 1: 'monatlich', 3: 'vierteljährlich', 6: 'halbjährlich', 12: 'jährlich' } as Record<number, string>)[n] ?? `alle ${n} Monate`;

export const versionInput = z.object({
  validFrom: isoDate,
  amountCents: cents,
  intervalMonths: z.number().int().min(1, 'Zwischen 1 und 60 Monaten.').max(60, 'Zwischen 1 und 60 Monaten.').nullable(),
  anchor: z.enum(['calendar', 'entry']).default('calendar'),
  proration: z.enum(['none', 'month']).default('month'),
  admissionFeeCents: cents.default(0),
  /** Age-based amounts: up to (and including) an age, ascending; older members pay amountCents. */
  ageBrackets: z.array(z.object({ upToAge: z.number().int().min(0).max(120), amountCents: cents }))
    .max(10)
    .refine((bs) => bs.every((b, i) => i === 0 || b.upToAge > bs[i - 1]!.upToAge), 'Altersstufen aufsteigend und ohne doppelte Alter angeben.')
    .default([]),
});

/** Where the income of a plan or article posts; null = the default account of the invoice kind. */
export const revenueInput = z.object({ accountId: z.uuid().nullish(), sphere: z.enum(SPHERES).nullish(), costCenterId: z.uuid().nullish() });
export const revenue = z.object({ accountId: z.uuid().nullable(), sphere: z.enum(SPHERES).nullable(), costCenterId: z.uuid().nullable() });

export const planCreate = z.object({
  name: z.string().trim().min(1, 'Pflichtfeld.').max(120),
  lineText: z.string().trim().min(1).max(200).default('{plan} {period_start}–{period_end}'),
  version: versionInput,
}).extend(revenueInput.shape);
export const planPatch = z.object({ name: z.string().trim().min(1).max(120).optional(), lineText: z.string().trim().min(1).max(200).optional() }).extend(revenueInput.shape);

export const planVersion = versionInput.extend({ id: z.uuid() });
export const plan = z.object({
  id: z.uuid(),
  name: z.string(),
  lineText: z.string(),
  status: z.enum(['active', 'retired']),
  versions: z.array(planVersion),
  current: planVersion.nullable(),
  assignedMembers: z.number(),
  /** true once a non-cancelled assessment exists: prices are frozen, corrections go forward. */
  billed: z.boolean(),
}).extend(revenue.shape);
export type Plan = z.infer<typeof plan>;

export const assignmentInput = z.object({
  feePlanId: z.uuid(),
  isMain: z.boolean().default(true),
  validFrom: isoDate,
  validTo: isoDate.nullish(),
  firstPeriodStart: isoDate.nullish(),
  overrideCents: cents.nullish(),
  overrideReason: z.string().trim().max(200).nullish(),
});
export const adjustmentInput = z.object({
  kind: z.enum(['pause', 'reduction']),
  startsOn: isoDate,
  endsOn: isoDate,
  /** reduction only: by an amount per period or by a percentage, exactly one */
  reductionCents: z.number().int().min(1, 'Mindestens 1 Cent.').max(100_000_000).nullish(),
  reductionPercent: z.number().int().min(1, 'Zwischen 1 und 100 %.').max(100, 'Zwischen 1 und 100 %.').nullish(),
  reason: z.string().trim().min(1, 'Bitte gib einen Grund an.').max(200),
});
export const adjustment = z.object({ id: z.uuid(), kind: z.enum(['pause', 'reduction']), startsOn: z.string(), endsOn: z.string(), reductionCents: z.number().nullable(), reductionPercent: z.number().nullable(), reason: z.string() });
export type FeeAdjustment = z.infer<typeof adjustment>;

export const assignment = z.object({
  id: z.uuid(),
  feePlanId: z.uuid(),
  planName: z.string(),
  isMain: z.boolean(),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  firstPeriodStart: z.string().nullable(),
  overrideCents: z.number().nullable(),
  overrideReason: z.string().nullable(),
  adjustments: z.array(adjustment),
  /** true once a non-cancelled assessment references it: start/first-period/amount are frozen, only the end can still move. */
  billed: z.boolean(),
});
export type Assignment = z.infer<typeof assignment>;

export const feeLine = z.object({
  key: z.string(),
  assignmentId: z.uuid(),
  slot: z.string(),
  kind: z.enum(['fee', 'admission']),
  periodStart: z.string(),
  periodEnd: z.string(),
  amountCents: z.number(),
  fullCents: z.number(),
  catchUp: z.boolean(),
  text: z.string(),
  explanation: z.string(),
});
export type FeeLine = z.infer<typeof feeLine>;
export const skippedLine = z.object({ slot: z.string(), periodStart: z.string(), periodEnd: z.string(), reason: z.string() });

export const memberFees = z.object({
  paymentMethod: z.enum(PAYMENT_METHODS),
  assignments: z.array(assignment),
});

export const calculatorResult = z.object({ lines: z.array(feeLine), skipped: z.array(skippedLine), totalCents: z.number() });

export const previewMember = z.object({
  memberId: z.uuid(),
  name: z.string(),
  membershipNumber: z.string(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  lines: z.array(feeLine),
  skipped: z.array(skippedLine),
  warnings: z.array(z.string()),
  /** one cause per warning, same order (runs from before this field: 'other') */
  warningCodes: z.array(z.enum(['no_payment_method', 'no_mandate', 'zero_amount', 'resigned', 'other'])),
  totalCents: z.number(),
  hash: z.string(),
});
export type PreviewMember = z.infer<typeof previewMember>;
export type WarningCode = PreviewMember['warningCodes'][number];

export const previewHousehold = z.object({
  householdId: z.uuid(),
  name: z.string(),
  payerName: z.string(),
  memberIds: z.array(z.uuid()),
  discountCents: z.number(),
  label: z.string(),
});
export type PreviewHouseholdDto = z.infer<typeof previewHousehold>;

export const feeRunCreate = z.object({
  until: isoDate,
  issueDate: isoDate.optional(),
  dueDate: isoDate.optional(),
  groupId: z.uuid().nullish(),
});
export const feeRun = z.object({
  id: z.uuid(),
  until: z.string(),
  issueDate: z.string(),
  dueDate: z.string(),
  groupId: z.uuid().nullable(),
  status: z.enum(['preview', 'posted', 'cancelled']),
  createdAt: z.string(),
  postedAt: z.string().nullable(),
  members: z.array(previewMember),
  /** households billed on one invoice to the payer, with their family discount */
  households: z.array(previewHousehold),
  totals: z.object({ members: z.number(), lines: z.number(), totalCents: z.number(), catchUpLines: z.number(), warnings: z.number() }),
  invoiceCount: z.number(),
  /** invoices with a payment, write-off or running direct debit: while above 0 the run cannot be undone */
  collectedInvoices: z.number(),
});
export type FeeRun = z.infer<typeof feeRun>;
export const feeRunSummary = feeRun.omit({ members: true, households: true });
export const feeRunPost = z.object({ excludeLineKeys: z.array(z.string()).max(100_000).default([]) });

/** Euro text as typed ("36,00", "1.234,5", "36 €") to cents; null if it is not an amount. */
export function parseEuro(input: string): number | null {
  const s = input.trim().replace(/\s|€/g, '');
  if (!s) return null;
  const normalized = s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s;
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}

export const euro = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
