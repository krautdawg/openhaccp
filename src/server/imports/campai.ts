import { z } from 'zod';
import { MANDATE_TARGETS, parseCents, parseCsvLines, parseDate, suggestMapping, tableHeader, TARGETS } from '../../shared/import.ts';
import type { Db } from '../db.ts';
import { Problem } from '../http/problem.ts';

/**
 * Campai adapter, file side (M11): the acceptance report compares Campai's export files with what OpenVerein holds.
 * It reads plain rows (header → cell), so a later read-only API reader only has to produce the same rows.
 */

const file = z.object({ fileName: z.string().max(200).optional(), content: z.string().max(5 * 1024 * 1024, 'Die Datei ist größer als 5 MB.') });
export const campaiReportInput = z.object({ members: file.optional(), mandates: file.optional(), subscriptions: file.optional(), openItems: file.optional() });
const line = z.object({
  key: z.enum(['members_active', 'members_former', 'debtors', 'mandates', 'subscriptions', 'open_items']),
  label: z.string(),
  campaiCount: z.number(),
  ovCount: z.number(),
  /** money totals in cents; null where the entity has no amount or OpenVerein does not hold it */
  campaiCents: z.number().nullable(),
  ovCents: z.number().nullable(),
  /** Campai keys (number, reference) not found in OpenVerein, at most 50 */
  missing: z.array(z.string()),
  note: z.string().nullable(),
});
export const campaiReportDto = z.object({ today: z.string(), files: z.array(z.string()), lines: z.array(line) });

const SUBSCRIPTION_TARGETS = {
  membershipNumber: TARGETS.membershipNumber,
  debtorNumber: TARGETS.debtorNumber,
  plan: { synonyms: ['plan', 'planname', 'beitragsart', 'beitragsarten', 'tarif', 'beitrag', 'fee', 'membershipfee'] },
  amount: { synonyms: ['amount', 'betrag', 'preis', 'price', 'summe', 'beitragshoehe'] },
  endDate: { synonyms: ['end', 'endat', 'enddate', 'ende', 'bis', 'enddatum', 'gueltigbis'] },
} as const;
const OPEN_ITEM_TARGETS = {
  receiptNumber: { synonyms: ['receiptnumber', 'belegnummer', 'rechnungsnummer', 'number', 'nummer', 'receipt', 'beleg'] },
  debtorNumber: TARGETS.debtorNumber,
  membershipNumber: TARGETS.membershipNumber,
  open: { synonyms: ['openamount', 'amountopen', 'offen', 'offenerbetrag', 'restbetrag', 'owed', 'totalowed', 'totalowedfromdebtor', 'offenerposten', 'ausstehend'] },
  amount: { synonyms: ['amount', 'betrag', 'gesamt', 'total', 'summe', 'bruttobetrag'] },
} as const;

/** Rows of one file as objects by target. */
function rowsOf<T extends string>(content: string, targets: Record<T, { synonyms: readonly string[] }>, what: string) {
  let lines: string[][];
  try {
    lines = parseCsvLines(content).map((l) => l.cells);
  } catch (err) {
    throw new Problem(400, 'csv', `Die Datei „${what}“ lässt sich nicht lesen.`, (err as Error).message);
  }
  const { headers, first } = tableHeader(lines);
  const mapping = suggestMapping<T>(headers, targets);
  return lines.slice(first).map((cells) => {
    const row: Partial<Record<T, string>> = {};
    headers.forEach((h, j) => { const t = mapping[h]; if (t && cells[j]?.trim() && !row[t]) row[t] = cells[j]!.trim(); });
    return row;
  });
}

const first50 = (xs: Iterable<string>) => [...xs].slice(0, 50);

export async function campaiReport(db: Db, organizationId: string, today: string, input: z.infer<typeof campaiReportInput>): Promise<z.infer<typeof campaiReportDto>> {
  if (!input.members && !input.mandates && !input.subscriptions && !input.openItems) throw new Problem(400, 'validation', 'Wähl mindestens eine Exportdatei aus Campai.');
  const lines: z.infer<typeof line>[] = [];
  const members = input.members ? rowsOf(input.members.content, TARGETS, 'Mitglieder') : [];
  const mandates = input.mandates ? rowsOf(input.mandates.content, MANDATE_TARGETS, 'Debitoren und Mandate') : [];

  if (input.members) {
    // Members by status on the report day: an exit date before today means former, like the import decides.
    const withNumber = members.filter((r) => r.membershipNumber && (!r.contactType || /member|mitglied/i.test(r.contactType) || r.joinDate));
    const former = (r: (typeof members)[number]) => { const x = r.exitDate ? parseDate(r.exitDate) : null; return !!x && x < today; };
    const ov = new Map((await db.selectFrom('member').where('organization_id', '=', organizationId).select(['membership_number', 'status']).where('membership_number', 'in', withNumber.length ? withNumber.map((r) => r.membershipNumber!) : ['']).execute()).map((m) => [m.membership_number, m.status]));
    for (const [key, label, pick, ovPick] of [
      ['members_active', 'Mitglieder (aktiv, gekündigt, künftig)', (r: (typeof members)[number]) => !former(r), (s: string) => s !== 'former'],
      ['members_former', 'Ehemalige Mitglieder', former, (s: string) => s === 'former'],
    ] as const) {
      const rows = withNumber.filter(pick);
      const found = rows.filter((r) => ov.has(r.membershipNumber!) && ovPick(ov.get(r.membershipNumber!)!));
      lines.push({ key, label, campaiCount: rows.length, ovCount: found.length, campaiCents: null, ovCents: null, missing: first50(rows.filter((r) => !found.includes(r)).map((r) => r.membershipNumber!)), note: null });
    }
  }

  if (input.members || input.mandates) {
    const debtors = new Set([...members, ...mandates].map((r) => r.debtorNumber).filter((n): n is string => !!n && /^\d{1,9}$/.test(n)));
    const ovDebtors = new Set((await db.selectFrom('debtor').where('organization_id', '=', organizationId).select('number').where('number', 'in', debtors.size ? [...debtors].map(Number) : [0]).execute()).map((d) => String(d.number)));
    lines.push({ key: 'debtors', label: 'Debitornummern', campaiCount: debtors.size, ovCount: ovDebtors.size, campaiCents: null, ovCents: null, missing: first50([...debtors].filter((n) => !ovDebtors.has(n))), note: null });
    const refs = new Set([...members, ...mandates].map((r) => r.mandateReference).filter((x): x is string => !!x));
    const ovRefs = new Set((await db.selectFrom('sepa_mandate').where('organization_id', '=', organizationId).select('reference').where('reference', 'in', refs.size ? [...refs] : ['']).execute()).map((m) => m.reference));
    lines.push({ key: 'mandates', label: 'SEPA-Mandate', campaiCount: refs.size, ovCount: ovRefs.size, campaiCents: null, ovCents: null, missing: first50([...refs].filter((r) => !ovRefs.has(r))), note: null });
  }

  if (input.subscriptions) {
    const subs = rowsOf(input.subscriptions.content, SUBSCRIPTION_TARGETS, 'Abos').filter((r) => r.membershipNumber || r.debtorNumber);
    const live = subs.filter((r) => { const end = r.endDate ? parseDate(r.endDate) : null; return !end || end >= today; });
    const bad = live.filter((r) => r.amount && parseCents(r.amount) === null);
    if (bad.length) throw new Problem(400, 'validation', `Abos: Betrag „${bad[0]!.amount}“ ist keine Zahl.`);
    const numbers = [...new Set(live.map((r) => r.membershipNumber).filter((x): x is string => !!x))];
    const assigned = numbers.length ? await db.selectFrom('fee_assignment').innerJoin('member', 'member.id', 'fee_assignment.member_id').select('member.membership_number').where('fee_assignment.organization_id', '=', organizationId).where('member.membership_number', 'in', numbers).where('fee_assignment.valid_from', '<=', today).where((eb) => eb.or([eb('fee_assignment.valid_to', 'is', null), eb('fee_assignment.valid_to', '>=', today)])).execute() : [];
    const have = new Set(assigned.map((a) => a.membership_number));
    const plans = new Set((await db.selectFrom('fee_plan').select('name').where('organization_id', '=', organizationId).execute()).map((p) => p.name.toLowerCase()));
    const unknownPlans = [...new Set(live.map((r) => r.plan).filter((p): p is string => !!p && !plans.has(p.toLowerCase())))];
    lines.push({
      key: 'subscriptions', label: 'Laufende Abos (Beitragszuordnungen)', campaiCount: live.length, ovCount: live.filter((r) => r.membershipNumber && have.has(r.membershipNumber)).length,
      campaiCents: live.reduce((s, r) => s + (r.amount ? parseCents(r.amount)! : 0), 0), ovCents: null,
      missing: first50(live.filter((r) => !r.membershipNumber || !have.has(r.membershipNumber)).map((r) => r.membershipNumber ?? `Debitor ${r.debtorNumber}`)),
      note: `Abos legt der Import nicht an; ordne die Beitragsarten in OpenVerein zu. Summe je Abrechnung aus Campai.${unknownPlans.length ? ` Beitragsarten ohne Gegenstück in OpenVerein: ${unknownPlans.join(', ')}.` : ''}`,
    });
  }

  if (input.openItems) {
    const items = rowsOf(input.openItems.content, OPEN_ITEM_TARGETS, 'Offene Posten');
    const cents = items.map((r) => { const v = r.open ?? r.amount; return v ? parseCents(v) : 0; });
    const badAt = cents.findIndex((c) => c === null);
    if (badAt >= 0) throw new Problem(400, 'validation', `Offene Posten: Betrag „${items[badAt]!.open ?? items[badAt]!.amount}“ ist keine Zahl.`);
    const open = items.map((r, i) => ({ ...r, cents: cents[i]! })).filter((r) => r.cents !== 0);
    const debtors = [...new Set(open.map((r) => r.debtorNumber).filter((x): x is string => !!x && /^\d{1,9}$/.test(x)))].map(Number);
    const memberNos = [...new Set(open.filter((r) => !r.debtorNumber).map((r) => r.membershipNumber).filter((x): x is string => !!x))];
    // Open invoices in OpenVerein of the same payers: by debtor number, else by membership number.
    const ov = debtors.length || memberNos.length ? await db.selectFrom('invoice')
      .select((eb) => [eb.fn.countAll<string>().as('n'), eb.fn.coalesce(eb.fn.sum<string>(eb('invoice.total_cents', '-', eb.ref('invoice.paid_cents'))), eb.val('0')).as('cents')])
      .where('invoice.organization_id', '=', organizationId).where('invoice.status', 'in', ['open', 'partially_paid'])
      .where((eb) => eb.or([
        eb('invoice.recipient_person_id', 'in', eb.selectFrom('debtor').select('person_id').where('organization_id', '=', organizationId).where('number', 'in', debtors.length ? debtors : [0])),
        eb('invoice.member_id', 'in', eb.selectFrom('member').select('id').where('organization_id', '=', organizationId).where('membership_number', 'in', memberNos.length ? memberNos : [''])),
      ])).executeTakeFirstOrThrow() : { n: '0', cents: '0' };
    lines.push({
      key: 'open_items', label: 'Offene Posten', campaiCount: open.length, ovCount: Number(ov.n), campaiCents: open.reduce((s, r) => s + r.cents, 0), ovCents: Number(ov.cents),
      missing: first50(open.map((r) => r.receiptNumber ?? r.debtorNumber ?? '').filter(Boolean)),
      note: 'Offene Belege übernimmt der Import nicht als Rechnungen: Ihre Buchung steckt im DATEV-Saldenvortrag. Zieh sie in Campai ein oder stell sie in OpenVerein neu aus.',
    });
  }
  const files = [input.members, input.mandates, input.subscriptions, input.openItems].flatMap((f) => (f?.fileName ? [f.fileName] : []));
  return { today, files, lines };
}
