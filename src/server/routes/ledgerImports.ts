import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Selectable } from 'kysely';
import { z } from 'zod';
import { ACCOUNT_KIND_LABEL, SPHERE_LABEL } from '../../shared/ledger.ts';
import { displayName } from '../../shared/members.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import type { Db, LedgerAccountTable, Sphere } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { BU_KEYS, CHART_COLUMNS, DatevFormatError, parseBuchungsstapel, parseChart } from '../ledger/datevImport.ts';
import { refreshPayment } from '../invoices/service.ts';
import { lockJournal, paymentContext, paymentLines, postEntry, reverseEntry, saldoAccount, splitGross, type Line } from '../ledger/service.ts';
import { requireClubWide, type Actor } from '../policy.ts';
import { isLive } from '../sepa/live.ts';

const tags = ['ledger'];
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 20_000;
const SALDO = 'saldo';
const de = (d: string) => d.split('-').reverse().join('.');
const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const fileInput = z.object({
  fileName: z.string().max(200).optional(),
  content: z.string().max(MAX_BYTES, 'Die Datei ist größer als 5 MB.'),
  /** From the dry run: the import only runs on exactly what was previewed. */
  planHash: z.string().max(100).optional(),
});

const chartRow = z.object({ line: z.number(), number: z.string(), name: z.string(), action: z.enum(['create', 'update', 'skip', 'conflict', 'error']), changes: z.array(z.object({ field: z.string(), before: z.string(), after: z.string() })), messages: z.array(z.string()) });
const chartCounts = z.object({ create: z.number(), update: z.number(), skip: z.number(), conflict: z.number(), error: z.number() });
const chartPreview = z.object({ rows: z.array(chartRow), counts: chartCounts, ignored: z.array(z.string()), planHash: z.string() });

const datevRow = z.object({ line: z.number(), action: z.enum(['create', 'skip', 'error']), date: z.string(), text: z.string(), amountCents: z.number(), debit: z.string(), credit: z.string(), messages: z.array(z.string()) });
const datevCounts = z.object({ create: z.number(), skip: z.number(), error: z.number() });
const datevPreview = z.object({
  header: z.object({ from: z.string().nullable(), to: z.string().nullable(), consultant: z.string(), client: z.string() }),
  rows: z.array(datevRow),
  counts: datevCounts,
  amountCents: z.number(),
  newAccount: z.string().nullable(),
  alreadyImportedAt: z.string().nullable(),
  /** Rows on a money account for whose dates a bank statement is already read in: they may be booked twice. */
  bankOverlap: z.number(),
  planHash: z.string(),
});
const runDto = z.object({ id: z.uuid(), fileName: z.string().nullable(), counts: z.record(z.string(), z.number()), createdAt: z.string(), rolledBackAt: z.string().nullable(), entryCount: z.number(), closed: z.boolean() });

type Account = Selectable<LedgerAccountTable>;
/** A DATEV personal account (Debitor) that is a payer's fixed debtor number in OpenVerein. */
type Debtor = { debtor: number; personId: string; name: string };
type PlannedRow = { line: number; date: string; text: string; amountCents: number; debit: string; credit: string; key: string; lines: Line[]; messages: string[]; usesSaldo: boolean; invoiceId: string | null; action: 'create' | 'skip' | 'error' };
const isDebtor = (a: unknown): a is Debtor => typeof a === 'object' && a !== null && 'debtor' in a;

export const ledgerImportRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;
  const seed = (q: Db, org: string) => sql`select ov_seed_ledger(${org}::uuid)`.execute(q);
  const settingsOf = async (q: Db, org: string) => q.selectFrom('ledger_setting').selectAll().where('organization_id', '=', org).executeTakeFirstOrThrow();

  // ---------- Chart of accounts (M26) ----------

  app.get('/ledger/accounts.csv', { schema: { tags, summary: 'Kontenplan als CSV (Konto, Bezeichnung, Art, Sphäre, DATEV-Konto, aktiv, ausgeblendet)' } }, async (req, reply) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'read');
    await seed(db, actor.organizationId);
    const accounts = await db.selectFrom('ledger_account').selectAll().where('organization_id', '=', actor.organizationId).orderBy('number').execute();
    // Formula guard: a name starting with = + - @ is not run as a formula by spreadsheet programs.
    const cell = (v: string) => `"${(/^[=+\-@]/.test(v) ? `'${v}` : v).replace(/"/g, '""')}"`;
    const rows = accounts.map((a) => [a.number, cell(a.name), ACCOUNT_KIND_LABEL[a.kind], SPHERE_LABEL[a.default_sphere], a.datev_number ?? '', a.retired_at ? 'nein' : 'ja', a.hidden ? 'ja' : 'nein'].join(';'));
    return reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="Kontenplan.csv"').send(`\uFEFF${[CHART_COLUMNS.join(';'), ...rows].join('\r\n')}\r\n`);
  });

  async function planChart(q: Db, actor: Actor, body: z.infer<typeof fileInput>) {
    const { rows, ignored, extf } = parseChart(body.content);
    if (!rows.length) throw new Problem(400, 'empty', 'Die Datei enthält keine Konten.');
    if (rows.length > MAX_ROWS) throw new Problem(400, 'too-many-rows', `Höchstens ${MAX_ROWS} Zeilen pro Import.`);
    await seed(q, actor.organizationId);
    const length = (await settingsOf(q, actor.organizationId)).datev_account_length;
    const accounts = await q.selectFrom('ledger_account').selectAll().where('organization_id', '=', actor.organizationId).execute();
    const seen = new Set<string>();
    const planned = rows.map((r) => {
      // EXTF files name the tax adviser's account: match by DATEV number first.
      const byDatev = extf && r.datev ? accounts.filter((a) => a.datev_number === r.datev) : [];
      const match = byDatev.length === 1 ? byDatev[0] : accounts.find((a) => a.number === r.number);
      const number = match?.number ?? r.number ?? '';
      const out = { line: r.line, number, name: r.name ?? match?.name ?? '', action: 'skip' as 'create' | 'update' | 'skip' | 'conflict' | 'error', changes: [] as { field: string; before: string; after: string }[], messages: [...r.errors], set: {} as Record<string, unknown> };
      if (r.datev && r.datev.length !== length) out.messages.push(`DATEV-Konto ${r.datev} hat nicht die Sachkontenlänge ${length} aus den DATEV-Einstellungen.`);
      if (number && seen.has(number)) out.messages.push(`Konto ${number} steht mehrfach in der Datei.`);
      if (out.messages.length) return { ...out, action: 'error' as const };
      seen.add(number);
      if (!match) {
        if (!r.name) return { ...out, action: 'error' as const, messages: ['Neues Konto ohne Bezeichnung.'] };
        if (!r.kind) return { ...out, action: 'error' as const, messages: ['Neues Konto ohne Art (Geldkonto, Einnahmen, Ausgaben oder Sonstiges).'] };
        if (r.kind === 'tax' || r.kind === 'transit') return { ...out, action: 'error' as const, messages: ['Steuer- und Transitkonten legt OpenVerein selbst an.'] };
        return { ...out, action: 'create' as const, set: { number, name: r.name, kind: r.kind, default_sphere: r.sphere ?? 'ideell', datev_number: r.datev ?? null, hidden: r.hidden ?? false, retired: r.active === false } };
      }
      if (r.kind && r.kind !== match.kind) return { ...out, action: 'conflict' as const, messages: [`Ist in OpenVerein „${ACCOUNT_KIND_LABEL[match.kind]}“, in der Datei „${ACCOUNT_KIND_LABEL[r.kind]}“. Die Art eines Kontos ändert der Import nicht.`] };
      const change = (field: string, column: string, before: unknown, after: unknown, show: (v: unknown) => string) => {
        if (after === undefined || after === before) return;
        out.changes.push({ field, before: show(before), after: show(after) });
        out.set[column] = after;
      };
      const yn = (v: unknown) => (v ? 'ja' : 'nein');
      change('Bezeichnung', 'name', match.name, r.name, String);
      change('Sphäre', 'default_sphere', match.default_sphere, r.sphere, (v) => SPHERE_LABEL[v as Sphere]);
      change('DATEV-Konto', 'datev_number', match.datev_number, extf ? undefined : r.datev, (v) => (v as string | null) ?? '—');
      change('aktiv', 'retired', !!match.retired_at, r.active === undefined ? undefined : !r.active, (v) => yn(!v));
      change('ausgeblendet', 'hidden', match.hidden, r.hidden, yn);
      return { ...out, id: match.id, action: out.changes.length ? ('update' as const) : ('skip' as const) };
    });
    const counts = { create: 0, update: 0, skip: 0, conflict: 0, error: 0 };
    for (const p of planned) counts[p.action]++;
    const planHash = sha(JSON.stringify([body.content, planned.map((p) => [p.line, p.action, p.set])])).slice(0, 32);
    return { planned, counts, ignored, planHash };
  }
  const chartDto = (p: Awaited<ReturnType<typeof planChart>>) => ({ rows: p.planned.map(({ line, number, name, action, changes, messages }) => ({ line, number, name, action, changes, messages })), counts: p.counts, ignored: p.ignored, planHash: p.planHash });

  app.post('/ledger/accounts/import/preview', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Kontenplan-Import probelaufen lassen (schreibt nichts)', body: fileInput, response: { 200: chartPreview } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'write');
    return chartDto(await planChart(db, actor, req.body));
  });

  app.post('/ledger/accounts/import', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Kontenplan importieren, wie im Probelauf gezeigt (löscht nie, ändert keine Kontoart)', body: fileInput.extend({ planHash: z.string().max(100) }), response: { 200: chartPreview } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'write');
    return db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${actor.organizationId}`}))`.execute(tx);
      const p = await planChart(tx, actor, req.body);
      if (p.planHash !== req.body.planHash) throw new Problem(409, 'plan-changed', 'Datei oder Kontenplan haben sich seit dem Probelauf geändert.', 'Starte den Probelauf neu.');
      for (const r of p.planned) {
        if (r.action === 'create') {
          const s = r.set as { number: string; name: string; kind: Exclude<LedgerAccountTable['kind'], 'tax' | 'transit'>; default_sphere: Sphere; datev_number: string | null; hidden: boolean; retired: boolean };
          const a = await tx.insertInto('ledger_account').values({ organization_id: actor.organizationId, number: s.number, name: s.name, kind: s.kind, default_sphere: s.default_sphere, datev_number: s.datev_number, hidden: s.hidden, retired_at: s.retired ? new Date() : null }).returning('id').executeTakeFirstOrThrow();
          await audit(tx, actor.organizationId, actor, { action: 'ledger.account_created', entityType: 'ledger_account', entityId: a.id, diff: { number: [null, s.number], name: [null, s.name], source: [null, 'import'] } });
        } else if (r.action === 'update' && 'id' in r) {
          const { retired, ...rest } = r.set as { retired?: boolean } & Record<string, unknown>;
          await tx.updateTable('ledger_account').set({ ...rest, ...(retired === undefined ? {} : { retired_at: retired ? new Date() : null }) }).where('id', '=', r.id).where('organization_id', '=', actor.organizationId).execute();
          await audit(tx, actor.organizationId, actor, { action: 'ledger.account_updated', entityType: 'ledger_account', entityId: r.id, diff: { ...Object.fromEntries(r.changes.map((c) => [c.field, [c.before, c.after]])), source: [null, 'import'] } });
        }
      }
      await audit(tx, actor.organizationId, actor, { action: 'ledger.accounts_imported', entityType: 'organization', entityId: actor.organizationId, diff: { counts: [null, p.counts], file: [null, req.body.fileName ?? null] } });
      return chartDto(p);
    });
  });

  // ---------- DATEV Buchungsstapel (M25: Saldenvortrag and the current year) ----------

  async function planDatev(q: Db, actor: Actor, body: z.infer<typeof fileInput>) {
    let parsed: ReturnType<typeof parseBuchungsstapel>;
    try {
      parsed = parseBuchungsstapel(body.content);
    } catch (err) {
      if (err instanceof DatevFormatError) throw new Problem(400, 'datev-format', err.message, 'Exportiere in DATEV oder im alten Programm einen „Buchungsstapel“ im Format EXTF.');
      throw new Problem(400, 'csv', 'Die Datei lässt sich nicht lesen.', (err as Error).message);
    }
    const { header, rows } = parsed;
    if (!rows.length) throw new Problem(400, 'empty', 'Die Datei enthält keine Buchungen.');
    if (rows.length > MAX_ROWS) throw new Problem(400, 'too-many-rows', `Höchstens ${MAX_ROWS} Buchungen pro Datei.`);
    const org = actor.organizationId;
    await seed(q, org);
    const settings = await settingsOf(q, org);
    const accounts: Account[] = await q.selectFrom('ledger_account').selectAll().where('organization_id', '=', org).orderBy('number').execute();
    const rates = await q.selectFrom('tax_rate').selectAll().where('organization_id', '=', org).execute();
    const centres = await q.selectFrom('cost_center').select(['id', 'code']).where('organization_id', '=', org).execute();
    const keys = rows.map((r) => r.key);
    // Rows of a run that stands (not rolled back) count as imported.
    const done = new Map((await q.selectFrom('journal_entry').innerJoin('import_run', 'import_run.id', 'journal_entry.source_id').select(['journal_entry.import_key', 'import_run.created_at']).where('journal_entry.organization_id', '=', org).where('journal_entry.source', '=', 'import').where('import_run.rolled_back_at', 'is', null).where('journal_entry.import_key', 'in', keys).execute()).map((e) => [e.import_key!, e.created_at]));
    const saldo = accounts.find((a) => a.datev_number === '9000') ?? accounts.find((a) => a.number === '9000');
    let needsSaldo = false;

    const debtors = new Map((await q.selectFrom('debtor').innerJoin('person', 'person.id', 'debtor.person_id').select(['debtor.number', 'debtor.person_id', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name']).where('debtor.organization_id', '=', org).execute()).map((d) => [d.number, { debtor: d.number, personId: d.person_id, name: displayName({ kind: d.kind, firstName: d.first_name, lastName: d.last_name, companyName: d.company_name }) }]));
    const openInvoices = await q.selectFrom('invoice').select(['id', 'number', 'kind', 'recipient_person_id', 'total_cents', 'paid_cents']).where('organization_id', '=', org).where('status', 'in', ['open', 'partially_paid']).where('kind', 'in', ['membership', 'dunning_fee', 'other']).orderBy('issue_date').orderBy('number').execute();
    const claimed = new Set<string>();
    const transit = accounts.find((a) => a.kind === 'transit' && !a.retired_at);
    const payment = await paymentContext(q, org);
    // Periods of the bank statements read in, by the money account their bookings post to.
    const statements = await q.selectFrom('bank_statement_import as s').innerJoin('bank_account as b', 'b.id', 's.bank_account_id').leftJoin('bank_transaction as t', 't.import_id', 's.id')
      .select(['b.name', 'b.ledger_account_id', sql<string | null>`coalesce(s.period_from, min(t.booking_date))::text`.as('from'), sql<string | null>`coalesce(s.period_to, max(t.booking_date))::text`.as('to')])
      .where('s.organization_id', '=', org).groupBy(['s.id', 'b.name', 'b.ledger_account_id']).execute();
    let bankOverlap = 0;

    const resolve = (n: string, errors: string[]): Account | typeof SALDO | Debtor | null => {
      const byDatev = accounts.filter((a) => a.datev_number === n);
      if (byDatev.length > 1) return (errors.push(`DATEV-Konto ${n} ist mehreren Konten zugeordnet (${byDatev.map((a) => a.number).join(', ')}).`), null);
      const a = byDatev[0] ?? accounts.find((x) => x.number === n);
      if (a?.retired_at) return (errors.push(`Konto ${a.number} ${a.name} ist stillgelegt.`), null);
      if (a) return a;
      // Saldenvorträge (Sachkonten 9000, Debitoren 9008, Kreditoren 9009 …) are the opening-balance counter-account.
      if (/^900\d$/.test(n)) return saldo ?? SALDO;
      if (n.length > settings.datev_account_length) {
        const d = debtors.get(Number(n));
        if (d) return d;
        // Debtors are 10000–69999 at Sachkontenlänge 4, creditors 70000–99999.
        errors.push(Number(n[0]) <= 6 ? `Debitor ${n} hat in OpenVerein keine Zahler:in. Übernimm die Debitornummern zuerst (Einstellungen → Import → Mandate) oder buche die Zeile von Hand.` : `Konto ${n} ist ein Kreditor; Kreditoren werden nicht übernommen.`);
        return null;
      }
      errors.push(`Konto ${n} gibt es im Kontenplan nicht. Lege es an oder trag die DATEV-Nummer am Konto ein.`);
      return null;
    };

    const planned: PlannedRow[] = [];
    for (const r of rows) planned.push(await planRow(r));
    async function planRow(r: (typeof rows)[number]): Promise<PlannedRow> {
      const errors = [...r.errors];
      const acc = r.account ? resolve(r.account, errors) : null;
      const contra = r.contra ? resolve(r.contra, errors) : null;
      const out = { line: r.line, date: r.date, text: r.text || 'DATEV-Import', amountCents: r.amountCents, debit: r.side === 'H' ? r.contra : r.account, credit: r.side === 'H' ? r.account : r.contra, key: r.key, lines: [] as Line[], messages: errors, usesSaldo: false, invoiceId: null as string | null };
      if (r.account && r.account === r.contra) errors.push('Konto und Gegenkonto sind gleich.');
      if (isDebtor(acc) && isDebtor(contra)) errors.push('Konto und Gegenkonto sind beide Debitoren.');
      if ((isDebtor(acc) || isDebtor(contra)) && r.buKey) errors.push('BU-Schlüssel an einer Debitorzeile wird nicht übernommen; die Steuer kommt aus der Rechnung.');
      if (r.date && settings.lock_date && r.date <= settings.lock_date) errors.push(`Liegt im abgeschlossenen Zeitraum (bis ${de(settings.lock_date)}).`);
      const id = (a: Account | typeof SALDO) => (a === SALDO ? SALDO : a.id);
      const kindOf = (a: Account | typeof SALDO) => (a === SALDO ? 'other' : a.kind);
      // Sphere: KOST1 1–4 (OpenVerein's own export), else the default of the side that is not money.
      let sphere: Sphere | undefined = ({ '1': 'ideell', '2': 'vermoegen', '3': 'zweck', '4': 'wirtschaft' } as const)[r.kost1 as '1'];
      let centre: string | null = null;
      if (r.kost1 && !sphere) {
        centre = centres.find((c) => c.code === r.kost1)?.id ?? null;
        if (!centre) errors.push(`KOST1 „${r.kost1}“ ist weder Sphäre (1–4) noch eine Kostenstelle.`);
      }
      if (r.kost2) {
        centre = centres.find((c) => c.code === r.kost2)?.id ?? null;
        if (!centre) errors.push(`Kostenstelle „${r.kost2}“ (KOST2) gibt es nicht. Lege sie unter Einstellungen an.`);
      }
      let rate: (typeof rates)[number] | undefined;
      let taxAccount: string | null = null;
      const bu = r.buKey ? BU_KEYS[r.buKey] : undefined;
      if (bu && r.date) {
        rate = rates.find((x) => x.rate_bp === bu.rateBp && x.valid_from <= r.date && (!x.valid_to || x.valid_to >= r.date) && (bu.tax === 'output' ? x.output_account_id : x.input_account_id));
        taxAccount = rate ? (bu.tax === 'output' ? rate.output_account_id : rate.input_account_id) : null;
        if (!rate) errors.push(`Kein Steuersatz ${bu.rateBp / 100} % mit ${bu.tax === 'output' ? 'Umsatzsteuer' : 'Vorsteuer'}konto am ${de(r.date)}.`);
      }
      if (errors.length || !acc || !contra) return { ...out, action: 'error' as const };
      const seenAt = done.get(r.key);
      if (seenAt) return { ...out, action: 'skip' as const, messages: [`Schon importiert am ${seenAt.toLocaleDateString('de-DE')}.`] };
      if (isDebtor(acc) || isDebtor(contra)) {
        // Money comes in when the money side is debited: S with the money account as Konto, H with it as Gegenkonto.
        const inflow = isDebtor(contra) === (r.side === 'S');
        return planDebtor(out, isDebtor(acc) ? acc : (contra as Debtor), (isDebtor(acc) ? contra : acc) as Account | typeof SALDO, inflow, sphere);
      }
      const detail = kindOf(contra) === 'money' ? acc : contra;
      sphere ??= detail === SALDO ? 'ideell' : detail.default_sphere;
      // The BU key belongs to the counter-account: it takes the net amount, the tax goes to the rate's account.
      const { net, tax } = splitGross(r.amountCents, rate && taxAccount ? rate.rate_bp : 0);
      // S: Konto in debit, Gegenkonto in credit; H the other way round.
      const side = (c: number, debit: boolean) => (debit ? { debitCents: c } : { creditCents: c });
      const common = { sphere, costCenterId: centre, text: r.voucher ? `Beleg ${r.voucher}`.slice(0, 200) : null };
      out.lines = [{ accountId: id(acc), ...side(r.amountCents, r.side === 'S'), ...common }, { accountId: id(contra), ...side(net, r.side === 'H'), ...common, taxRateId: rate?.id ?? null }];
      if (tax && taxAccount) out.lines.push({ accountId: taxAccount, ...side(tax, r.side === 'H'), ...common, taxRateId: rate!.id });
      out.usesSaldo = acc === SALDO || contra === SALDO;
      if (out.usesSaldo) needsSaldo = true;
      return flagOverlap({ ...out, action: 'create' as const });
    }

    /**
     * Cash basis has no receivables: a row between a money account and a debtor is the payment, and it books the
     * income. On an open invoice of that payer over exactly the amount it is recorded as that invoice's payment and
     * posts to the invoice's revenue accounts; otherwise it goes to Geldtransit, to be rebooked by hand.
     * Rows between a debtor and anything else (the invoice itself, its opening balance) post nothing.
     */
    async function planDebtor(out: Omit<PlannedRow, 'action'>, d: Debtor, other: Account | typeof SALDO, inflow: boolean, sphere: Sphere | undefined): Promise<PlannedRow> {
      const who = `Debitor ${d.debtor} (${d.name})`;
      const text = `${out.text} · ${who}`.slice(0, 300);
      if (other === SALDO || other.kind !== 'money') return { ...out, action: 'skip' as const, messages: [`Forderung an ${who}: OpenVerein bucht erst die Zahlung, sie bringt die Einnahme.`] };
      let invoice: (typeof openInvoices)[number] | undefined;
      for (const i of inflow ? openInvoices : []) {
        if (i.recipient_person_id !== d.personId || claimed.has(i.id) || Number(i.total_cents) - Number(i.paid_cents) !== out.amountCents) continue;
        // A live direct debit will collect it; recording a bank payment as well would count it twice.
        if (await isLive(q, i.id)) continue;
        invoice = i;
        break;
      }
      if (invoice) {
        const lines = await paymentLines(q, payment, { invoice_id: invoice.id, kind: invoice.kind, total_cents: Number(invoice.total_cents), booked_on: out.date }, out.amountCents, other.id);
        if (lines) {
          claimed.add(invoice.id);
          return flagOverlap({ ...out, text, lines, invoiceId: invoice.id, action: 'create' as const, messages: [`Zahlung auf Rechnung ${invoice.number} von ${d.name}.`] });
        }
      }
      if (!transit) return { ...out, action: 'error' as const, messages: ['Es gibt kein Geldtransitkonto.'] };
      const s = sphere ?? transit.default_sphere;
      out.lines = [{ accountId: other.id, ...(inflow ? { debitCents: out.amountCents } : { creditCents: out.amountCents }), sphere: s }, { accountId: transit.id, ...(inflow ? { creditCents: out.amountCents } : { debitCents: out.amountCents }), sphere: s }];
      const why = inflow ? `Keine offene Rechnung von ${d.name} über diesen Betrag` : `Auszahlung an ${d.name}`;
      return flagOverlap({ ...out, text, action: 'create' as const, messages: [`${why}: auf ${transit.number} ${transit.name} gebucht. Buche es dort auf das richtige Konto um.`] });
    }

    function flagOverlap(p: PlannedRow): PlannedRow {
      if (p.usesSaldo) return p;
      const money = new Set(accounts.filter((a) => a.kind === 'money').map((a) => a.id));
      const hit = statements.find((st) => st.from && st.to && st.from <= p.date && p.date <= st.to && p.lines.some((l) => money.has(l.accountId) && l.accountId === (st.ledger_account_id ?? settings.bank_account_id)));
      if (!hit) return p;
      bankOverlap++;
      return { ...p, messages: [...p.messages, `Für ${hit.name} ist ein Kontoauszug vom ${de(hit.from!)} bis ${de(hit.to!)} schon eingelesen: diese Zahlung steht womöglich doppelt im Journal.`] };
    }
    const counts = { create: 0, skip: 0, error: 0 };
    for (const p of planned) counts[p.action]++;
    const newAccount = needsSaldo ? '9000 Saldenvorträge' : null;
    const planHash = sha(JSON.stringify([body.content, settings.lock_date, newAccount, planned.map((p) => [p.line, p.action, p.lines, p.invoiceId])])).slice(0, 32);
    return { header, planned, counts, newAccount, planHash, bankOverlap, cashAccountId: settings.cash_account_id, amountCents: planned.filter((p) => p.action === 'create').reduce((s, p) => s + p.amountCents, 0) };
  }

  app.post('/ledger/imports/datev/preview', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'DATEV-Buchungsstapel (Saldenvortrag, laufendes Jahr) probelaufen lassen (schreibt nichts)', body: fileInput, response: { 200: datevPreview } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'write');
    const p = await planDatev(db, actor, req.body);
    const earlier = await db.selectFrom('import_run').select('created_at').where('organization_id', '=', actor.organizationId).where('kind', '=', 'datev').where('file_sha256', '=', sha(req.body.content)).where('rolled_back_at', 'is', null).orderBy('created_at', 'desc').executeTakeFirst();
    return {
      header: { from: p.header.from, to: p.header.to, consultant: p.header.consultant, client: p.header.client },
      rows: p.planned.map(({ line, action, date, text, amountCents, debit, credit, messages }) => ({ line, action, date, text, amountCents, debit, credit, messages })),
      counts: p.counts,
      amountCents: p.amountCents,
      newAccount: p.newAccount,
      alreadyImportedAt: earlier?.created_at.toISOString() ?? null,
      bankOverlap: p.bankOverlap,
      planHash: p.planHash,
    };
  });

  app.post('/ledger/imports/datev', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'DATEV-Buchungsstapel buchen, wie im Probelauf gezeigt (Zeilen mit Fehlern und schon importierte werden übersprungen)', body: fileInput.extend({ planHash: z.string().max(100) }), response: { 201: runDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'write');
    const org = actor.organizationId;
    const run = await db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${org}`}))`.execute(tx);
      await lockJournal(tx, org);
      const p = await planDatev(tx, actor, req.body);
      if (p.planHash !== req.body.planHash) throw new Problem(409, 'plan-changed', 'Datei, Kontenplan oder Sperrdatum haben sich seit dem Probelauf geändert.', 'Starte den Probelauf neu.');
      if (!p.counts.create) throw new Problem(409, 'nothing-to-import', 'In der Datei ist nichts Neues zu buchen.');
      // The plan read the invoices unlocked: lock the matched ones (by id, like every invoice lock) and check they are still as planned.
      const matched = p.planned.filter((r) => r.action === 'create' && r.invoiceId);
      if (matched.length) {
        const locked = new Map((await tx.selectFrom('invoice').select(['id', 'status', 'total_cents', 'paid_cents']).where('organization_id', '=', org).where('id', 'in', matched.map((r) => r.invoiceId!)).orderBy('id').forUpdate().execute()).map((i) => [i.id, i]));
        for (const r of matched) {
          const i = locked.get(r.invoiceId!);
          if (!i || !['open', 'partially_paid'].includes(i.status) || Number(i.total_cents) - Number(i.paid_cents) !== r.amountCents || (await isLive(tx, i.id))) {
            throw new Problem(409, 'plan-changed', 'Eine zugeordnete Rechnung wurde inzwischen bezahlt, geändert oder in einen Lastschrifteinzug genommen.', 'Starte den Probelauf neu.');
          }
        }
      }
      const run = await tx.insertInto('import_run').values({ organization_id: org, kind: 'datev', file_name: req.body.fileName ?? null, file_sha256: sha(req.body.content), preset: 'datev-extf', counts: JSON.stringify(p.counts), created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      let saldo = '';
      if (p.newAccount) {
        saldo = await saldoAccount(tx, org, actor, `import ${run.id}`);
      }
      for (const r of p.planned) {
        if (r.action !== 'create') continue;
        const entry = await postEntry(tx, org, { date: r.date, text: r.text, source: 'import', sourceId: run.id, createdBy: actor.userId, importKey: r.key, lines: r.lines.map((l) => (l.accountId === SALDO ? { ...l, accountId: saldo } : l)) });
        if (r.invoiceId) {
          // The entry above carries the money; the allocation only settles the invoice (see syncAllocations).
          const money = r.lines[0]!.accountId;
          const a = await tx.insertInto('allocation').values({ organization_id: org, invoice_id: r.invoiceId, amount_cents: r.amountCents, booked_on: r.date, method: money === p.cashAccountId ? 'cash' : 'transfer', note: `DATEV-Import${req.body.fileName ? ` ${req.body.fileName}` : ''}, Zeile ${r.line}`.slice(0, 500), created_by: actor.userId, import_run_id: run.id, journal_entry_id: entry.id }).returning('id').executeTakeFirstOrThrow();
          await refreshPayment(tx, r.invoiceId);
          await audit(tx, org, actor, { action: 'invoice.payment', entityType: 'invoice', entityId: r.invoiceId, diff: { allocation: [null, a.id], amountCents: [null, r.amountCents], source: [null, `import ${run.id}`] } });
        }
      }
      await audit(tx, org, actor, { action: 'import.datev', entityType: 'import_run', entityId: run.id, diff: { counts: [null, p.counts], file: [null, req.body.fileName ?? null], amountCents: [null, p.amountCents] } });
      return run;
    });
    reply.status(201);
    return (await runsOf(actor.organizationId, run.id))[0]!;
  });

  async function runsOf(org: string, id?: string) {
    const lock = (await db.selectFrom('ledger_setting').select('lock_date').where('organization_id', '=', org).executeTakeFirst())?.lock_date ?? null;
    const runs = await db
      .selectFrom('import_run')
      .select(['import_run.id', 'import_run.file_name', 'import_run.counts', 'import_run.created_at', 'import_run.rolled_back_at'])
      .select((eb) => [
        eb.selectFrom('journal_entry').select(sql<number>`count(*)::int`.as('n')).where('journal_entry.source', '=', 'import').whereRef('journal_entry.source_id', '=', 'import_run.id').as('entries'),
        eb.selectFrom('journal_entry').select(sql<string | null>`min(entry_date)::text`.as('d')).where('journal_entry.source', '=', 'import').whereRef('journal_entry.source_id', '=', 'import_run.id').as('first'),
      ])
      .where('import_run.organization_id', '=', org)
      .where('import_run.kind', '=', 'datev')
      .$if(!!id, (q) => q.where('import_run.id', '=', id!))
      .orderBy('import_run.created_at', 'desc')
      .execute();
    return runs.map((r) => ({ id: r.id, fileName: r.file_name, counts: r.counts as Record<string, number>, createdAt: r.created_at.toISOString(), rolledBackAt: r.rolled_back_at?.toISOString() ?? null, entryCount: Number(r.entries ?? 0), closed: !!lock && !!r.first && r.first <= lock }));
  }

  app.get('/ledger/imports', { schema: { tags, summary: 'Bisherige DATEV-Importe', response: { 200: z.array(runDto) } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'read');
    return runsOf(actor.organizationId);
  });

  app.post('/ledger/imports/:id/rollback', { schema: { tags, summary: 'DATEV-Import zurücknehmen: storniert jede Buchung des Imports auf ihr Datum (nur solange keine im abgeschlossenen Zeitraum liegt)', params: z.object({ id: z.uuid() }), body: z.object({}).optional(), response: { 200: runDto } } }, async (req) => {
    const actor = requireActor(req);
    requireClubWide(actor, 'ledger', 'write');
    const org = actor.organizationId;
    await db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${org}`}))`.execute(tx);
      await lockJournal(tx, org);
      const run = await tx.selectFrom('import_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', org).where('kind', '=', 'datev').forUpdate().executeTakeFirst();
      if (!run) throw notFound('Import');
      if (run.rolled_back_at) throw new Problem(409, 'rolled-back', 'Dieser Import ist schon zurückgenommen.');
      const lock = (await settingsOf(tx, org)).lock_date;
      // Entries already reversed by hand stay as they are.
      const entries = await tx.selectFrom('journal_entry as e').select(['e.id', 'e.entry_date']).where('e.organization_id', '=', org).where('e.source', '=', 'import').where('e.source_id', '=', run.id).where((eb) => eb.not(eb.exists(eb.selectFrom('journal_entry as r').select('r.id').whereRef('r.reverses_id', '=', 'e.id')))).orderBy('e.number').execute();
      const closed = lock ? entries.filter((e) => e.entry_date <= lock) : [];
      if (closed.length) throw new Problem(409, 'period-locked', 'Der Import lässt sich nicht mehr zurücknehmen.', `${closed.length} Buchungen liegen im abgeschlossenen Zeitraum (bis ${de(lock!)}). Korrigiere sie einzeln mit Stornobuchungen im offenen Zeitraum.`);
      for (const e of entries) await reverseEntry(tx, org, e.id, e.entry_date, actor.userId, 'reversal', run.id);
      const payments = await tx.updateTable('allocation').set({ status: 'reversed', reversed_at: new Date() }).where('organization_id', '=', org).where('import_run_id', '=', run.id).where('status', '=', 'confirmed').returning(['id', 'invoice_id', 'amount_cents']).execute();
      for (const a of payments) {
        await refreshPayment(tx, a.invoice_id);
        await audit(tx, org, actor, { action: 'invoice.payment_reversed', entityType: 'invoice', entityId: a.invoice_id, diff: { allocation: [a.id, null], amountCents: [a.amount_cents, 0] } });
      }
      await tx.updateTable('import_run').set({ rolled_back_at: new Date() }).where('id', '=', run.id).execute();
      await audit(tx, org, actor, { action: 'import.rolled_back', entityType: 'import_run', entityId: run.id, diff: { reversed: [null, entries.length], payments: [null, payments.length] } });
    });
    return (await runsOf(org, req.params.id))[0]!;
  });
};
