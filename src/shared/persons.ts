import { z } from 'zod';
import { patchOf } from './patch.ts';

export const date = z.iso.date('Bitte ein Datum im Format JJJJ-MM-TT angeben.');
const optText = (max: number) => z.string().trim().max(max).nullish().transform((v) => (v ? v : null));

const POSTAL: Record<string, RegExp> = { DE: /^\d{5}$/, AT: /^\d{4}$/, CH: /^\d{4}$/ };

export function postalCodeProblem(postalCode: string | null | undefined, country: string | null | undefined) {
  const re = POSTAL[country ?? 'DE'];
  if (!postalCode || !re || re.test(postalCode)) return null;
  return (country ?? 'DE') === 'DE' ? 'Die PLZ hat in Deutschland 5 Ziffern.' : 'Die PLZ hat in Österreich und der Schweiz 4 Ziffern.';
}

/** Person fields shared by create and update. Restricted fields may be absent in responses. */
const personBase = z.object({
  kind: z.enum(['natural', 'organisation']),
  firstName: optText(100),
  lastName: optText(100),
  companyName: optText(200),
  birthDate: date.nullish(),
  email: z.email('Bitte eine gültige E-Mail-Adresse angeben.').max(254).nullish().or(z.literal('').transform(() => null)),
  phone: optText(50),
  street: optText(200),
  postalCode: optText(20),
  city: optText(100),
  country: z.string().length(2).toUpperCase(),
  note: optText(4000),
  /** custom field values by field id */
  custom: z.record(z.uuid(), z.unknown()),
});

function checkPerson(p: { kind?: string; lastName?: string | null; companyName?: string | null; postalCode?: string | null; country?: string }, ctx: z.RefinementCtx, partial = false) {
  if (!partial || p.kind !== undefined) {
    if (p.kind === 'organisation' ? !p.companyName : !p.lastName) {
      ctx.addIssue({ code: 'custom', path: [p.kind === 'organisation' ? 'companyName' : 'lastName'], message: 'Pflichtfeld.' });
    }
  }
  // On partial updates without a country, the route checks against the stored country.
  if (partial && p.country === undefined) return;
  const problem = postalCodeProblem(p.postalCode, p.country);
  if (problem) ctx.addIssue({ code: 'custom', path: ['postalCode'], message: problem });
}

export const personCreate = personBase
  .extend({ kind: personBase.shape.kind.default('natural'), country: personBase.shape.country.default('DE'), custom: personBase.shape.custom.optional() })
  .superRefine((v, ctx) => checkPerson(v, ctx));
export type PersonCreate = z.input<typeof personCreate>;

export const personPatch = patchOf(personBase).strict().superRefine((v, ctx) => checkPerson(v, ctx, true));

export const person = z.object({
  id: z.uuid(),
  /** send back as If-Match when changing */
  version: z.string(),
  kind: z.enum(['natural', 'organisation']),
  name: z.string(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  companyName: z.string().nullable(),
  birthDate: z.string().nullable().optional(),
  email: z.string().nullable().optional(),
  phone: z.string().nullable().optional(),
  street: z.string().nullable(),
  postalCode: z.string().nullable(),
  city: z.string().nullable(),
  country: z.string(),
  note: z.string().nullable().optional(),
  custom: z.record(z.string(), z.unknown()),
  status: z.enum(['active', 'archived']),
  anonymised: z.boolean(),
  createdAt: z.string(),
});
export type Person = z.infer<typeof person>;

export const personListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  status: z.enum(['active', 'archived', 'all']).default('active'),
  limit: z.coerce.number().int().min(1).max(500).default(100),
  offset: z.coerce.number().int().min(0).default(0),
});
export const personList = z.object({ items: z.array(person), total: z.number() });

export function displayName(p: { kind: string; firstName?: string | null; lastName?: string | null; companyName?: string | null }) {
  if (p.kind === 'organisation') return p.companyName ?? '';
  return [p.lastName, p.firstName].filter(Boolean).join(', ');
}

/** A letter (DIN 5008) to one or more persons, rendered as one PDF. */
export const letterInput = z.object({
  personIds: z.array(z.uuid()).min(1).max(500),
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(20_000),
});
