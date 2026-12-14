import { z } from 'zod';
import { isValidBic, isValidIban, normalizeIban } from './iban.ts';

const iban = z.string().trim().max(42).transform(normalizeIban).refine(isValidIban, 'Diese IBAN ist nicht gültig (Prüfziffer).');
const bic = z.string().trim().max(11).nullish().transform((v) => (v ? v.replace(/\s+/g, '').toUpperCase() : null)).refine((v) => !v || isValidBic(v), 'Diese BIC ist nicht gültig.');

export const MANDATE_STATUS_LABEL = { pending_evidence: 'Unterschrift fehlt', active: 'Aktiv', revoked: 'Widerrufen', expired: 'Abgelaufen', final: 'Letzte Lastschrift erfolgt' } as const;
export const MANDATE_STATUSES = ['pending_evidence', 'active', 'revoked', 'expired', 'final'] as const;

export const mandateCreate = z.object({
  reference: z.string().trim().regex(/^[A-Za-z0-9/?:().,'+ -]{1,35}$/, 'Höchstens 35 Zeichen: Buchstaben, Ziffern und / - ? : ( ) . , \' +').optional(),
  signedOn: z.iso.date('Bitte das Datum der Unterschrift angeben.'),
  accountHolder: z.string().trim().min(2, 'Pflichtfeld.').max(70),
  iban,
  bic,
  type: z.enum(['recurrent', 'one_off']).default('recurrent'),
  pendingEvidence: z.boolean().default(false),
});

/** New bank account for an existing mandate (same account holder): the reference stays, no new signature. */
export const mandateAccountChange = z.object({ iban, bic });

export const mandate = z.object({
  id: z.uuid(),
  personId: z.uuid(),
  reference: z.string(),
  signedOn: z.string(),
  accountHolder: z.string(),
  ibanMasked: z.string(),
  /** only for users who may see IBANs */
  iban: z.string().optional(),
  bic: z.string().nullable(),
  type: z.enum(['recurrent', 'one_off']),
  status: z.enum(MANDATE_STATUSES),
  lastCollectedOn: z.string().nullable(),
  /** false until the first debit: OpenVerein collects recurrent mandates as RCUR either way (rulebook since 2016) */
  firstCollected: z.boolean(),
  /** system the mandate was taken over from, reference and signature date unchanged */
  importedFrom: z.string().nullable(),
  createdAt: z.string(),
  revokedOn: z.string().nullable(),
  revokeReason: z.string().nullable(),
});
export type Mandate = z.infer<typeof mandate>;

export const bankAccountInput = z.object({
  name: z.string().trim().min(1).max(80),
  iban,
  bic,
  openingBalanceCents: z.number().int().default(0),
  openingDate: z.iso.date(),
  minLeadDays: z.number().int().min(1).max(15).default(2),
  orderLimitCents: z.number().int().positive().nullish(),
});
export const bankAccount = z.object({
  id: z.uuid(),
  name: z.string(),
  iban: z.string(),
  bic: z.string().nullable(),
  openingBalanceCents: z.number(),
  openingDate: z.string(),
  minLeadDays: z.number(),
  orderLimitCents: z.number().nullable(),
  balanceCents: z.number(),
  lastBookingDate: z.string().nullable(),
  unmatched: z.number(),
});
export type BankAccount = z.infer<typeof bankAccount>;

export const READINESS_LABEL = { ok: 'Bereit', no_mandate: 'Kein aktives Mandat', in_run: 'Bereits in einem Einzug', not_debit: 'Zahlt nicht per Lastschrift', no_iban: 'Keine Bankverbindung', no_prenotification: 'Keine Vorabankündigung mit diesem Mandat' } as const;
export const candidate = z.object({
  invoiceId: z.uuid(),
  number: z.string(),
  recipientName: z.string(),
  memberId: z.uuid().nullable(),
  dueDate: z.string().nullable(),
  openCents: z.number(),
  kind: z.string(),
  mandateReference: z.string().nullable(),
  /** earliest debit date announced by a separate pre-notification (null when the invoice itself announced it) */
  collectFrom: z.string().nullable(),
  readiness: z.enum(['ok', 'no_mandate', 'in_run', 'not_debit', 'no_iban', 'no_prenotification']),
});
export type Candidate = z.infer<typeof candidate>;

export const runCreate = z.object({
  kind: z.enum(['debit', 'transfer']).default('debit'),
  bankAccountId: z.uuid(),
  collectionDate: z.iso.date(),
  invoiceIds: z.array(z.uuid()).min(1, 'Wähle mindestens eine Rechnung.').max(10_000),
});

export const RUN_STATUS_LABEL = { draft: 'Entwurf', generated: 'Datei erzeugt', downloaded: 'Heruntergeladen', submitted: 'Bei der Bank eingereicht', settled: 'Abgeschlossen', released: 'Freigegeben (nicht eingereicht)' } as const;
export const run = z.object({
  id: z.uuid(),
  kind: z.enum(['debit', 'transfer']),
  bankAccountId: z.uuid(),
  bankAccountName: z.string(),
  collectionDate: z.string(),
  status: z.enum(['draft', 'generated', 'downloaded', 'submitted', 'settled', 'released']),
  createdAt: z.string(),
  itemCount: z.number(),
  totalCents: z.number(),
  files: z.array(z.object({ position: z.number(), messageId: z.string(), sequenceType: z.string().nullable(), itemCount: z.number(), controlSumCents: z.number(), sha256: z.string(), downloadedAt: z.string().nullable() })),
  items: z.array(z.object({ id: z.uuid(), endToEndId: z.string(), name: z.string(), amountCents: z.number(), status: z.enum(['included', 'settled', 'returned', 'withdrawn']), invoiceNumbers: z.array(z.string()), mandateReference: z.string().nullable() })),
});
export type Run = z.infer<typeof run>;
export const runSummary = run.omit({ items: true, files: true });

export const importInput = z.object({
  format: z.enum(['camt053', 'csv']),
  fileName: z.string().max(200).optional(),
  content: z.string().min(1).max(50 * 1024 * 1024),
  /** import although the closing balance does not match, with the reason */
  balanceOverrideReason: z.string().trim().min(3).max(300).optional(),
});
export const importResult = z.object({
  id: z.uuid(),
  imported: z.number(),
  duplicates: z.number(),
  autoMatched: z.number(),
  returns: z.number(),
  /** movements booked by a rule marked "automatisch buchen" */
  autoBooked: z.number(),
  warnings: z.array(z.string()),
});

export const suggestion = z.object({ invoiceId: z.uuid(), number: z.string(), recipientName: z.string(), personId: z.uuid(), openCents: z.number(), score: z.number(), rule: z.string(), reasons: z.array(z.string()) });
const sphere = z.enum(['ideell', 'vermoegen', 'zweck', 'wirtschaft']);
/** The booking rule that fits an open movement (account rules only; payer rules show up as suggestions). */
export const ruleHint = z.object({ id: z.uuid(), name: z.string(), accountId: z.uuid(), accountLabel: z.string(), sphere: sphere.nullable(), costCenterId: z.uuid().nullable(), autoBook: z.boolean() });
export const bankTx = z.object({
  id: z.uuid(),
  bankAccountId: z.uuid(),
  bookingDate: z.string(),
  amountCents: z.number(),
  counterpartyName: z.string().nullable(),
  counterpartyIbanMasked: z.string().nullable(),
  remittance: z.string(),
  endToEndId: z.string().nullable(),
  returnReason: z.string().nullable(),
  status: z.enum(['unmatched', 'matched', 'ignored', 'booked']),
  note: z.string().nullable(),
  /** journal entry number when booked straight to a ledger account */
  journalNumber: z.number().nullable(),
  allocations: z.array(z.object({ invoiceId: z.uuid(), number: z.string().nullable(), amountCents: z.number() })),
  suggestions: z.array(suggestion),
  rule: ruleHint.nullable(),
  /** supplier receipt this outgoing movement paid or confirmed */
  receipt: z.object({ id: z.uuid(), supplier: z.string(), number: z.string().nullable() }).nullable(),
});
export type BankTx = z.infer<typeof bankTx>;
/** A receipt an outgoing movement can be linked to: open, or already paid from the same bank account and not linked yet. */
export const receiptCandidate = z.object({ id: z.uuid(), supplier: z.string(), number: z.string().nullable(), receiptDate: z.string(), totalCents: z.number(), status: z.enum(['open', 'paid']) });
export type ReceiptCandidate = z.infer<typeof receiptCandidate>;
export const allocateInput = z.object({
  allocations: z.array(z.object({ invoiceId: z.uuid(), amountCents: z.number().int().positive() })).min(1).max(100),
  /** store a payer rule: later payments from this IBAN suggest the first invoice's recipient and household */
  remember: z.boolean().optional(),
});

/** Several bank movements without invoice to one ledger account, sphere and cost centre (all income or all expense). */
export const bankBookInput = z.object({
  transactionIds: z.array(z.uuid()).min(1).max(500),
  accountId: z.uuid(),
  sphere: sphere.optional(),
  costCenterId: z.uuid().nullish(),
  taxRateId: z.uuid().nullish(),
});

/** One movement split across invoices and/or ledger postings; the parts add up to the amount exactly. */
export const splitInput = z
  .object({
    allocations: z.array(z.object({ invoiceId: z.uuid(), amountCents: z.number().int().positive() })).max(100).default([]),
    postings: z.array(z.object({ accountId: z.uuid(), amountCents: z.number().int().positive(), sphere: sphere.nullish(), costCenterId: z.uuid().nullish(), taxRateId: z.uuid().nullish(), text: z.string().trim().max(200).nullish() })).max(20).default([]),
  })
  .refine((b) => b.allocations.length + b.postings.length >= 1, 'Mindestens ein Teil.');

const contains = z.string().trim().min(2, 'Mindestens 2 Zeichen.').max(140).nullish().transform((v) => v || null);
/** A booking rule: conditions (all given ones must hold) and one target, a ledger account or a payer. */
export const bankRuleInput = z.object({
  name: z.string().trim().min(1, 'Pflichtfeld.').max(100),
  counterpartyContains: contains,
  purposeContains: contains,
  /** a typed IBAN, or the IBAN of a movement via fromTransactionId (the UI only sees masked IBANs) */
  iban: iban.nullish(),
  fromTransactionId: z.uuid().nullish(),
  accountId: z.uuid().nullish(),
  sphere: sphere.nullish(),
  costCenterId: z.uuid().nullish(),
  personId: z.uuid().nullish(),
  autoBook: z.boolean().default(false),
});
export const bankRule = z.object({
  id: z.uuid(),
  name: z.string(),
  counterpartyContains: z.string().nullable(),
  purposeContains: z.string().nullable(),
  ibanMasked: z.string().nullable(),
  accountId: z.uuid().nullable(),
  accountLabel: z.string().nullable(),
  sphere: sphere.nullable(),
  costCenterId: z.uuid().nullable(),
  personId: z.uuid().nullable(),
  personName: z.string().nullable(),
  autoBook: z.boolean(),
});
export type BankRule = z.infer<typeof bankRule>;
