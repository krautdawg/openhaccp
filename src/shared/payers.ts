import { z } from 'zod';

export const CONTACT_TYPE_LABEL = { member: 'Mitglied', address: 'Adresse', customer: 'Kunde', sponsor: 'Sponsor', contributor: 'Ehrenamt', employee: 'Angestellt', supplier: 'Lieferant' } as const;

/** Who pays for a member, with the payer's fixed DATEV debtor number (null until the first issued invoice). */
export const payerSummary = z.object({
  payer: z.object({
    personId: z.uuid(),
    name: z.string(),
    /** the payer's own membership, if they are a member */
    memberId: z.uuid().nullable(),
    membershipNumber: z.string().nullable(),
    debtorNumber: z.number().int().nullable(),
    contactType: z.enum(Object.keys(CONTACT_TYPE_LABEL) as [keyof typeof CONTACT_TYPE_LABEL, ...(keyof typeof CONTACT_TYPE_LABEL)[]]),
    /** the member pays for themselves */
    self: z.boolean(),
  }),
  household: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  /** the members whose fees this payer pays (the member alone without a household) */
  paysFor: z.array(z.object({ memberId: z.uuid(), name: z.string(), membershipNumber: z.string(), feePlan: z.string().nullable() })),
});
export type PayerSummary = z.infer<typeof payerSummary>;

export const statement = z.object({
  personId: z.uuid(),
  name: z.string(),
  debtorNumber: z.number().int().nullable(),
  lines: z.array(z.object({ date: z.string(), text: z.string(), debitCents: z.number().int(), creditCents: z.number().int(), balanceCents: z.number().int() })),
  /** positive: owed to the club; negative: credit of the payer */
  balanceCents: z.number().int(),
});
export type Statement = z.infer<typeof statement>;
