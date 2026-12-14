import { createHash } from 'node:crypto';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql } from 'kysely';
import { z } from 'zod';
import { isValidBic, isValidCreditorId, isValidIban, normalizeIban } from '../../shared/iban.ts';
import { checkCustomValue, CUSTOM_FIELD_TYPE_LABEL } from '../../shared/customFields.ts';
import { contactTypeOf, countryCode, customCell, genderOf, MANDATE_TARGETS, netxpRules, norm, parseCsvLines, parseDate, paymentMethodOf, presetColumns, PRESETS, suggestMapping, tableHeader, TARGETS, type CustomTarget, type MandateTarget, type Preset, type Target } from '../../shared/import.ts';
import { audit } from '../audit.ts';
import { requireActor } from '../auth/session.ts';
import { blindIndex, encrypt } from '../crypto.ts';
import type { Db } from '../db.ts';
import { notFound, Problem } from '../http/problem.ts';
import { campaiReport, campaiReportDto, campaiReportInput } from '../imports/campai.ts';
import { applyFees, feeImportInput, feeSummaryDto, planFees } from '../imports/fees.ts';
import { lockFees } from '../fees/lock.ts';
import { fieldsFor, writeCustom } from '../members/custom.ts';
import { orgToday } from '../members/query.ts';
import { requireClubWide, requirePermission, restrictedFields, scopeOf, type Actor } from '../policy.ts';
import { insertMember } from './members.ts';
import { insertMandate } from './sepa.ts';

const tags = ['imports'];
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_ROWS = 10_000;
const targetEnum = z.enum(Object.keys(TARGETS) as [Target, ...Target[]]).or(z.custom<CustomTarget>((v) => typeof v === 'string' && /^custom:[0-9a-f-]{36}$/.test(v), 'Unbekanntes Ziel.'));
// Import targets and the person column a role may have hidden.
const FIELD_OF: Partial<Record<Target, string>> = { birthDate: 'birth_date', email: 'email', phone: 'phone', note: 'note', street: 'street', iban: 'iban', bic: 'iban', accountHolder: 'iban', mandateReference: 'iban', mandateDate: 'iban' };

const importInput = z.object({
  fileName: z.string().max(200).optional(),
  content: z.string().max(MAX_BYTES, 'Die Datei ist größer als 5 MB.'),
  mapping: z.record(z.string(), targetEnum.nullable()).optional(),
  matchKey: z.enum(['number', 'email', 'name_birth']).default('number'),
  preset: z.enum(Object.keys(PRESETS) as [Preset, ...Preset[]]).default('generic'),
  /** From the dry run: the import only runs on exactly what was previewed. */
  planHash: z.string().max(100).optional(),
});
const rowResult = z.object({ line: z.number(), action: z.enum(['create', 'update', 'skip', 'error']), name: z.string(), messages: z.array(z.string()) });
const countsDto = z.object({ create: z.number(), update: z.number(), skip: z.number(), error: z.number() });
const previewDto = z.object({
  headers: z.array(z.string()),
  mapping: z.record(z.string(), targetEnum.nullable()),
  unmapped: z.array(z.string()),
  rows: z.array(rowResult),
  counts: countsDto,
  /** groups the import creates: tags become segments, departments divisions, Campai groups teams */
  newGroups: z.array(z.object({ name: z.string(), kind: z.enum(['division', 'segment', 'team']) })),
  planHash: z.string(),
  alreadyImportedAt: z.string().nullable(),
});
const runDto = z.object({ id: z.uuid(), kind: z.enum(['members', 'mandates', 'fees']), fileName: z.string().nullable(), preset: z.string().nullable(), counts: z.record(z.string(), z.number()), createdAt: z.string(), rolledBackAt: z.string().nullable(), rows: z.array(rowResult).optional() });

type Row = Partial<Record<Target, string>>;
type GroupKind = 'division' | 'segment' | 'team';
type ContactType = NonNullable<ReturnType<typeof contactTypeOf>>;
interface Planned {
  line: number;
  action: 'create' | 'update' | 'skip' | 'error';
  name: string;
  messages: string[];
  row: Row;
  /** custom field values by field id, already checked */
  custom: Record<string, unknown>;
  /** a contact without membership (sponsor, customer …): a person only */
  personOnly: boolean;
  contactType: ContactType | null;
  sourceId?: string;
  debtorNumber?: number;
  memberId?: string;
  personId?: string;
  /** row versions of the matched member, so a change since the dry run makes the plan stale */
  version?: string;
}

const like = (v: string) => v.replace(/[\\%_]/g, (c) => `\\${c}`);
const splitGroups = (v?: string) => [...new Map((v ?? '').split(/[,;|\n]/).map((x) => x.trim()).filter(Boolean).map((x) => [x.toLowerCase(), x])).values()];
/** Group columns and the kind of group a new name becomes (PM: tags → segment groups, M08). */
const groupColumns = (preset: Preset): [Target, GroupKind][] => [['departments', 'division'], ['groups', preset === 'campai' ? 'team' : 'segment'], ['tags', 'segment']];

/** debtor.number allows nine digits; imported numbers stay at eight so the counter above them never runs out. */
const MAX_DEBTOR = 99_999_999;

/** Locks the club's debtor counter (ov_assign_debtor_number takes the same row lock), creating it first so a club without invoices locks too. */
async function lockDebtorCounter(tx: Db, organizationId: string) {
  await sql`insert into number_sequence (organization_id, kind, year, next_value) values (${organizationId}, 'debtor', 0, 10000) on conflict do nothing`.execute(tx);
  await sql`select 1 from number_sequence where organization_id = ${organizationId} and kind = 'debtor' and year = 0 for update`.execute(tx);
}

/** Takes over a debtor number from the old system; the counter continues above it (callers hold the counter lock). */
async function takeOverDebtorNumber(tx: Db, actor: Actor, personId: string, n: number, source: string) {
  await tx.insertInto('debtor').values({ person_id: personId, organization_id: actor.organizationId, number: n }).execute();
  await sql`insert into number_sequence (organization_id, kind, year, next_value) values (${actor.organizationId}, 'debtor', 0, greatest(10000, ${n + 1}))
    on conflict (organization_id, kind, year) do update set next_value = greatest(number_sequence.next_value, excluded.next_value)`.execute(tx);
  await audit(tx, actor.organizationId, actor, { action: 'debtor.imported', entityType: 'person', entityId: personId, diff: { debtorNumber: [null, n], source: [null, source] } });
}

/** Reads the CSV text of an upload into headers and data rows (one header row, or Campai's group row plus column names). */
function readTable(content: string) {
  let lines: { cells: string[]; line: number }[];
  try {
    lines = parseCsvLines(content);
  } catch (err) {
    throw new Problem(400, 'csv', 'Die Datei lässt sich nicht lesen.', (err as Error).message);
  }
  const { headers, first } = tableHeader(lines.map((l) => l.cells));
  const rows = lines.slice(first);
  if (!rows.length) throw new Problem(400, 'empty', 'Die Datei enthält keine Datenzeilen.');
  if (rows.length > MAX_ROWS) throw new Problem(400, 'too-many-rows', `Höchstens ${MAX_ROWS} Zeilen pro Import.`);
  return { headers, rows };
}

export const importRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  const guard = (actor: Actor) => {
    requirePermission(actor, 'imports', 'write');
    requirePermission(actor, 'members', 'write');
    if (scopeOf(actor, 'members', 'write') !== null) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Importe laufen für den ganzen Verein.', { permission: 'members:write (ganzer Verein)' });
  };

  /** Validates every row with the rules the database enforces, and decides create / update / skip / error. */
  async function plan(q: Db, actor: Actor, body: z.infer<typeof importInput>) {
    const { headers, rows: table } = readTable(body.content);
    // The club's custom fields are targets too, suggested by their label.
    const fields = await fieldsFor(q, actor);
    const customTargets = Object.fromEntries(fields.map((f) => [`custom:${f.id}`, { synonyms: [norm(f.label), norm(f.key)] }]));
    const mapping: Record<string, Target | CustomTarget | null> = body.mapping ?? suggestMapping<Target | CustomTarget>(headers, { ...TARGETS, ...customTargets }, presetColumns(body.preset));
    for (const t of Object.values(mapping)) if (t?.startsWith('custom:') && !customTargets[t]) throw new Problem(400, 'validation', 'Die Zuordnung nennt ein unbekanntes oder archiviertes Feld.', 'Starte den Probelauf ohne diese Zuordnung neu.');
    const system = PRESETS[body.preset];
    const kinds = groupColumns(body.preset);
    // Bank data and hidden fields need the same rights as entering them by hand.
    const mapped = new Set(Object.values(mapping).filter((t): t is Target => !!t && !t.startsWith('custom:')));
    const hidden = restrictedFields(actor);
    for (const t of mapped) {
      const col = FIELD_OF[t];
      if (col && hidden.has(col)) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', `Die Spalte „${TARGETS[t].label}“ darfst Du nicht sehen, also auch nicht importieren.`, { permission: `members.field.${col}` });
    }
    // Same gate as entering a mandate by hand, including the second factor.
    if (mapped.has('iban')) requirePermission(actor, 'sepa', 'write');

    const today = await orgToday(q, actor.organizationId);
    const groups = await q.selectFrom('club_group').select(['id', 'name', 'archived_at']).where('organization_id', '=', actor.organizationId).execute();
    const newGroups = new Map<string, { name: string; kind: GroupKind }>();
    const seenKeys = new Set<string>();
    const seenNumbers = new Set<string>();
    const seenDebtors = new Set<number>();
    const planned: Planned[] = [];
    // Netxp rules read fixed columns by name, whatever they are mapped to, and need the numbers the file has twice.
    const column = new Map(headers.map((h, j) => [norm(h), j]));
    const numberCol = headers.findIndex((h) => mapping[h] === 'membershipNumber');
    const numberCount = new Map<string, number>();
    for (const { cells } of numberCol < 0 ? [] : table) { const n = cells[numberCol]?.trim(); if (n) numberCount.set(n, (numberCount.get(n) ?? 0) + 1); }
    const duplicateNumbers = new Set([...numberCount].filter(([, n]) => n > 1).map(([k]) => k));
    for (const { cells, line } of table) {
      let row: Row = {};
      const rawCustom: Record<string, string> = {};
      headers.forEach((h, j) => {
        const t = mapping[h];
        if (!t || !cells[j]?.trim()) return;
        if (t.startsWith('custom:')) rawCustom[t.slice(7)] = cells[j]!.trim();
        else row[t as Target] = cells[j]!.trim();
      });
      const errors: string[] = [];
      const notes: string[] = [];
      if (body.preset === 'netxp') {
        const r = netxpRules((n) => (column.has(norm(n)) ? (cells[column.get(norm(n))!] ?? '') : undefined), row, { today, duplicateNumbers });
        row = r.row;
        errors.push(...r.errors);
        notes.push(...r.notes);
      }
      const name = [row.lastName ?? row.companyName, row.firstName].filter(Boolean).join(', ') || `Zeile ${line}`;
      if (cells.length > headers.length && cells.slice(headers.length).some((c) => c.trim())) notes.push('Die Zeile hat mehr Spalten als die Kopfzeile; der Rest wird ignoriert.');
      if (!row.lastName && !row.companyName) errors.push('Nachname oder Firma fehlt.');
      for (const k of ['birthDate', 'joinDate', 'noticeDate', 'exitDate', 'mandateDate'] as const) {
        if (row[k] && !parseDate(row[k]!)) errors.push(`${TARGETS[k].label} „${row[k]}“ ist kein Datum.`);
      }
      const contactType = row.contactType ? contactTypeOf(row.contactType) : null;
      if (row.contactType && !contactType) notes.push(`Kontaktart „${row.contactType}“ unbekannt; sie bleibt offen.`);
      // A contact that is no member (sponsor, customer …) and has no entry date becomes a person without membership.
      const personOnly = !!contactType && contactType !== 'member' && !row.joinDate;
      if (!row.joinDate && !personOnly) errors.push('Eintrittsdatum fehlt.');
      if (personOnly && kinds.some(([c]) => row[c])) notes.push('Gruppen, Abteilungen und Tags gelten nur für Mitglieder; sie werden hier nicht übernommen.');
      if (personOnly && row.iban) notes.push('Kein Mitglied: Das Mandat übernimmst Du unter „Debitoren und Mandate“.');
      if (row.gender && !genderOf(row.gender)) notes.push(`Geschlecht „${row.gender}“ unbekannt; es bleibt leer.`);
      if (row.paymentMethod && !paymentMethodOf(row.paymentMethod)) notes.push(`Zahlungsart „${row.paymentMethod}“ unbekannt; sie bleibt, wie sie ist.`);
      if (row.exitReason && row.exitReason.length > 200) errors.push('Austrittsgrund ist länger als 200 Zeichen.');
      if (row.exitReason && !row.exitDate) notes.push('Austrittsgrund ohne Austrittsdatum wird nicht übernommen.');
      let debtorNumber: number | undefined;
      if (row.debtorNumber) {
        const n = /^\d{1,9}$/.test(row.debtorNumber) ? Number(row.debtorNumber) : 0;
        if (n > 0 && n <= MAX_DEBTOR) debtorNumber = n;
        else errors.push(n ? `Debitornummer ${n} ist zu groß: Übernommen werden höchstens acht Ziffern, damit neue Debitornummern frei bleiben.` : `Debitornummer „${row.debtorNumber}“ ist keine Zahl (höchstens acht Ziffern).`);
      }
      const custom: Record<string, unknown> = {};
      for (const [id, v] of Object.entries(rawCustom)) {
        const f = fields.find((x) => x.id === id)!;
        const cell = customCell(f.type, v);
        // An empty cell never gets here, so an unreadable date, number or Yes/No is named instead of dropped in silence.
        if (cell === undefined) {
          errors.push(`${f.label} „${v}“ ist kein ${CUSTOM_FIELD_TYPE_LABEL[f.type]}.`);
          continue;
        }
        const r = checkCustomValue({ ...f, required: false }, cell);
        if (r.ok) custom[id] = r.value;
        else errors.push(`${r.message} („${v}“)`);
      }
      const join = row.joinDate ? parseDate(row.joinDate) : null;
      const exit = row.exitDate ? parseDate(row.exitDate) : null;
      if (row.email && !z.email().safeParse(row.email).success) errors.push(`E-Mail „${row.email}“ ist ungültig.`);
      if (row.iban && !isValidIban(normalizeIban(row.iban))) errors.push('IBAN ist ungültig.');
      if (row.iban && !row.mandateDate) notes.push('IBAN ohne Mandatsdatum: Das Mandat wird nicht übernommen.');
      if (row.mandateReference && !/^[A-Za-z0-9/?:().,'+ -]{1,35}$/.test(row.mandateReference)) errors.push('Mandatsreferenz enthält unzulässige Zeichen.');
      // Same rules as a mandate entered by hand (Codex review of #8).
      if (row.iban && row.mandateDate && parseDate(row.mandateDate) && parseDate(row.mandateDate)! > today) errors.push('Das Mandat ist auf einen Tag in der Zukunft datiert.');
      if (row.bic && !isValidBic(row.bic.replace(/\s+/g, '').toUpperCase())) errors.push(`BIC „${row.bic}“ ist ungültig.`);
      if (row.accountHolder && row.accountHolder.length > 70) errors.push('Kontoinhaber:in ist länger als 70 Zeichen.');
      if (row.country && !countryCode(row.country)) notes.push(`Land „${row.country}“ unbekannt; es bleibt Deutschland.`);
      if (row.membershipNumber && row.membershipNumber.length > 40) errors.push('Mitgliedsnummer ist länger als 40 Zeichen.');
      const rowNewGroups: { name: string; kind: GroupKind }[] = [];
      for (const [col, kind] of personOnly ? [] : kinds) {
        for (const g of splitGroups(row[col])) {
          const known = groups.find((e) => e.name.toLowerCase() === g.toLowerCase());
          if (g.length > 120) errors.push(`Gruppenname „${g.slice(0, 30)}…“ ist zu lang.`);
          else if (known?.archived_at) errors.push(`Gruppe „${known.name}“ ist archiviert.`);
          else if (!known) rowNewGroups.push({ name: g, kind });
        }
      }
      // Where the row came from: an id column, else the membership number, else type and contact number.
      const sourceId = row.sourceId ?? row.membershipNumber ?? (row.contactNumber ? `${contactType ?? 'address'}:${row.contactNumber}` : undefined);
      const key = sourceId ? `source|${sourceId}` : body.matchKey === 'number' ? row.membershipNumber : body.matchKey === 'email' ? (row.email ? `${row.email.toLowerCase()}|${(row.firstName ?? '').toLowerCase()}` : undefined) : row.lastName && row.birthDate ? `${row.lastName.toLowerCase()}|${(row.firstName ?? '').toLowerCase()}|${parseDate(row.birthDate)}` : undefined;
      const base = { line, name, row, custom, personOnly, contactType, sourceId };
      if (errors.length) {
        planned.push({ ...base, action: 'error', messages: [...errors, ...notes] });
        continue;
      }
      // Only valid rows claim their key, so a later corrected row is not skipped.
      if (key && seenKeys.has(key)) {
        planned.push({ ...base, action: 'skip', messages: ['Kommt in der Datei doppelt vor.'] });
        continue;
      }
      if (key) seenKeys.add(key);
      // The source id from an earlier run of the same system wins over every other key (B-spec M10).
      const bySource = sourceId ? await q.selectFrom('person').leftJoin('member', 'member.person_id', 'person.id').select(['person.id as person_id', 'person.updated_at as person_updated_at', 'member.id', 'member.join_date', 'member.updated_at']).where('person.organization_id', '=', actor.organizationId).where('person.source_system', '=', system).where('person.source_id', '=', sourceId).executeTakeFirst() : undefined;
      if (bySource && !bySource.id && !personOnly) {
        planned.push({ ...base, action: 'error', messages: ['Diesen Kontakt gibt es schon, aber ohne Mitgliedschaft. Leg die Mitgliedschaft in OpenVerein an und importiere dann erneut.'] });
        continue;
      }
      // Match an existing member by the chosen key (families share e-mail addresses, so the first name counts too).
      // Contacts without membership are only matched by their source id.
      let m = q.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select(['member.id', 'member.person_id', 'member.join_date', 'member.membership_number', 'member.updated_at', 'person.updated_at as person_updated_at']).where('member.organization_id', '=', actor.organizationId);
      if (body.matchKey === 'number') m = row.membershipNumber ? m.where('member.membership_number', '=', row.membershipNumber) : m.where(sql<boolean>`false`);
      else if (body.matchKey === 'email') m = row.email ? m.where(sql<boolean>`lower(person.email) = ${row.email.toLowerCase()}`).where('person.first_name', 'ilike', like(row.firstName ?? '')) : m.where(sql<boolean>`false`);
      else m = row.lastName && row.birthDate ? m.where('person.last_name', 'ilike', like(row.lastName)).where('person.first_name', 'ilike', like(row.firstName ?? '')).where('person.birth_date', '=', parseDate(row.birthDate)) : m.where(sql<boolean>`false`);
      // A key that fits several members (twins, namesakes) is a conflict, never an arbitrary pick.
      const matches = bySource ? [{ ...bySource, person_id: bySource.person_id }] : personOnly ? [] : await m.limit(2).execute();
      if (matches.length > 1) {
        planned.push({ ...base, action: 'error', messages: ['Mehrere Mitglieder passen zu dieser Zeile. Ergänze die Mitgliedsnummer und importiere mit ihr als Schlüssel.'] });
        continue;
      }
      const match = matches[0];
      const effectiveJoin = match ? match.join_date : join;
      if (exit && effectiveJoin && exit < effectiveJoin) {
        planned.push({ ...base, action: 'error', messages: ['Austritt liegt vor dem Eintritt.'] });
        continue;
      }
      if (!match && row.membershipNumber && !personOnly) {
        const taken = (await q.selectFrom('member').select('id').where('organization_id', '=', actor.organizationId).where('membership_number', '=', row.membershipNumber).executeTakeFirst()) || seenNumbers.has(row.membershipNumber);
        if (taken) {
          planned.push({ ...base, action: 'error', messages: [`Mitgliedsnummer ${row.membershipNumber} ist schon vergeben.`] });
          continue;
        }
        seenNumbers.add(row.membershipNumber);
      }
      // Debtor numbers are kept as they are and never changed; a clash is reported, the row still imports.
      let setDebtor: number | undefined;
      if (debtorNumber) {
        const owner = await q.selectFrom('debtor').select('person_id').where('organization_id', '=', actor.organizationId).where('number', '=', debtorNumber).executeTakeFirst();
        const own = match ? await q.selectFrom('debtor').select('number').where('person_id', '=', match.person_id).executeTakeFirst() : undefined;
        if (owner && owner.person_id !== match?.person_id) notes.push(`Debitornummer ${debtorNumber} gehört schon jemand anderem; sie wird nicht übernommen.`);
        else if (own && own.number !== debtorNumber) notes.push(`Hat schon die Debitornummer ${own.number}; sie bleibt.`);
        else if (!own && seenDebtors.has(debtorNumber)) notes.push(`Debitornummer ${debtorNumber} kommt in der Datei doppelt vor; sie wird nicht übernommen.`);
        else if (!own) setDebtor = debtorNumber;
        if (setDebtor) seenDebtors.add(setDebtor);
      }
      for (const g of rowNewGroups) if (!newGroups.has(g.name.toLowerCase())) newGroups.set(g.name.toLowerCase(), g);
      planned.push({ ...base, action: match ? 'update' : 'create', messages: notes, debtorNumber: setDebtor, memberId: match?.id ?? undefined, personId: match?.person_id, version: match ? `${match.updated_at?.toISOString() ?? ''}|${match.person_updated_at.toISOString()}` : undefined });
    }
    const c = { create: 0, update: 0, skip: 0, error: 0 };
    for (const p of planned) c[p.action]++;
    // The hash binds what will happen (create or update which member, in which state, which new groups),
    // not only the input: a member created or changed since the dry run makes the plan stale (Codex review of #8).
    const planHash = createHash('sha256').update(JSON.stringify([body.content, mapping, body.matchKey, body.preset, today, planned.map((p) => [p.line, p.action, p.memberId ?? null, p.personId ?? null, p.version ?? null, p.debtorNumber ?? null]), [...newGroups.keys()].sort()])).digest('hex').slice(0, 32);
    return { headers, mapping, unmapped: headers.filter((h) => !mapping[h]), planned, counts: c, newGroups: [...newGroups.values()], planHash, today };
  }

  app.post('/imports/members/preview', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Mitglieder-Import probelaufen lassen (schreibt nichts)', body: importInput, response: { 200: previewDto } } }, async (req) => {
    const actor = requireActor(req);
    guard(actor);
    const p = await plan(db, actor, req.body);
    const sha = createHash('sha256').update(req.body.content).digest('hex');
    const earlier = await db.selectFrom('import_run').select('created_at').where('organization_id', '=', actor.organizationId).where('kind', '=', 'members').where('file_sha256', '=', sha).where('rolled_back_at', 'is', null).orderBy('created_at', 'desc').executeTakeFirst();
    return { headers: p.headers, mapping: p.mapping, unmapped: p.unmapped, counts: p.counts, newGroups: p.newGroups, planHash: p.planHash, alreadyImportedAt: earlier?.created_at.toISOString() ?? null, rows: p.planned.map(({ line, action, name, messages }) => ({ line, action, name, messages })) };
  });

  app.post('/imports/members', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Mitglieder importieren, wie im Probelauf gezeigt (Zeilen mit Fehlern werden übersprungen)', body: importInput.extend({ planHash: z.string().max(100) }), response: { 201: runDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    guard(actor);
    const result = await db.transaction().execute(async (tx) => {
      // One import at a time per club; the plan is recomputed under the lock and must match the dry run.
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${actor.organizationId}`}))`.execute(tx);
      await lockDebtorCounter(tx, actor.organizationId);
      // Lock the matched members and persons (in id order) before the plan is checked: an edit between the check and
      // the row's write would otherwise be overwritten with the file's older value.
      const matched = (await plan(tx, actor, req.body)).planned.filter((r) => r.action === 'update');
      const memberIds = matched.map((r) => r.memberId).filter((x): x is string => !!x).sort();
      const personIds = matched.map((r) => r.personId).filter((x): x is string => !!x).sort();
      if (memberIds.length) await tx.selectFrom('member').select('id').where('id', 'in', memberIds).orderBy('id').forUpdate().execute();
      if (personIds.length) await tx.selectFrom('person').select('id').where('id', 'in', personIds).orderBy('id').forUpdate().execute();
      const p = await plan(tx, actor, req.body);
      if (p.planHash !== req.body.planHash) throw new Problem(409, 'plan-changed', 'Datei oder Einstellungen haben sich seit dem Probelauf geändert.', 'Starte den Probelauf neu.');
      const run = await tx.insertInto('import_run').values({ organization_id: actor.organizationId, file_name: req.body.fileName ?? null, file_sha256: createHash('sha256').update(req.body.content).digest('hex'), preset: req.body.preset, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      const groupIds = new Map<string, string>((await tx.selectFrom('club_group').select(['id', 'name']).where('organization_id', '=', actor.organizationId).execute()).map((g) => [g.name.toLowerCase(), g.id]));
      const codes = new Set((await tx.selectFrom('club_group').select('short_code').where('organization_id', '=', actor.organizationId).execute()).map((g) => g.short_code));
      for (const { name, kind } of p.newGroups) {
        const g = await tx.insertInto('club_group').values({ organization_id: actor.organizationId, name, kind, short_code: shortCode(name, codes), import_run_id: run.id }).returning('id').executeTakeFirstOrThrow();
        groupIds.set(name.toLowerCase(), g.id);
      }
      for (const r of p.planned) {
        if (r.action !== 'create' && r.action !== 'update') continue;
        // Each row in its own savepoint: a rejection the dry run could not foresee fails that row, not the file.
        await sql`savepoint import_row`.execute(tx);
        try {
          r.messages.push(...(await applyRow(tx, actor, run.id, r, groupIds, p.today, req.body.preset)));
          await sql`release savepoint import_row`.execute(tx);
        } catch (err) {
          await sql`rollback to savepoint import_row`.execute(tx);
          r.action = 'error';
          r.messages = [err instanceof Problem ? `${err.message} ${err.detail ?? ''}`.trim() : 'Die Datenbank hat die Zeile abgelehnt.'];
        }
      }
      const c = { create: 0, update: 0, skip: 0, error: 0 };
      for (const x of p.planned) c[x.action]++;
      const after = await tx.updateTable('import_run').set({ counts: JSON.stringify(c) }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'import.members', entityType: 'import_run', entityId: run.id, diff: { counts: [null, c], file: [null, req.body.fileName ?? null] } });
      return { run: after, rows: p.planned };
    });
    reply.status(201);
    return { ...toRunDto(result.run), rows: result.rows.filter((r) => r.action === 'error' || r.messages.length).map(({ line, action, name, messages }) => ({ line, action, name, messages })) };
  });

  /** Writes one row; returns notes for the report. */
  async function applyRow(tx: Db, actor: Actor, runId: string, r: Planned, groupIds: Map<string, string>, today: string, preset: Preset): Promise<string[]> {
    const row = r.row;
    const notes: string[] = [];
    const system = PRESETS[preset];
    const d = (v?: string) => (v ? parseDate(v) : null);
    const organisation = !!row.companyName && !row.lastName;
    const person = {
      kind: organisation ? ('organisation' as const) : ('natural' as const),
      firstName: organisation ? null : (row.firstName ?? null),
      lastName: row.lastName ?? null,
      companyName: row.companyName ?? null,
      gender: row.gender ? genderOf(row.gender) : null,
      birthDate: d(row.birthDate),
      email: row.email ?? null,
      phone: row.phone ?? null,
      street: row.street ?? null,
      postalCode: row.postalCode ?? null,
      city: row.city ?? null,
      country: (row.country && countryCode(row.country)) || 'DE',
      note: row.note ?? null,
    };
    const exitDate = d(row.exitDate);
    const left = !!exitDate && exitDate < today;
    const groups = r.personOnly ? [] : [...new Set(groupColumns(preset).flatMap(([col]) => splitGroups(row[col])).map((g) => groupIds.get(g.toLowerCase())).filter((x): x is string => !!x))];
    let memberId = r.memberId;
    let personId = r.personId;
    const source = r.sourceId ? { source_system: system, source_id: r.sourceId } : {};
    if (r.action === 'create' && r.personOnly) {
      const { gender, birthDate, firstName, lastName, companyName, postalCode, ...rest } = person;
      const p = await tx.insertInto('person').values({ organization_id: actor.organizationId, ...rest, gender, birth_date: birthDate, first_name: firstName, last_name: lastName, company_name: companyName, postal_code: postalCode, contact_type: r.contactType!, import_run_id: runId, ...source }).returning('id').executeTakeFirstOrThrow();
      personId = p.id;
      await writeCustom(tx, actor, personId, r.custom, 'patch');
      await audit(tx, actor.organizationId, actor, { action: 'person.imported', entityType: 'person', entityId: personId, diff: { contactType: [null, r.contactType], source: [null, system] } });
    } else if (r.action === 'create') {
      memberId = await insertMember(tx, actor, { ...person, preferredChannel: 'email', joinDate: d(row.joinDate)!, applicationDate: null, groupIds: groups, membershipNumber: row.membershipNumber, custom: r.custom }, today, 'member.imported', runId);
      personId = (await tx.selectFrom('member').select('person_id').where('id', '=', memberId).executeTakeFirstOrThrow()).person_id;
      if (r.sourceId) await tx.updateTable('person').set(source).where('id', '=', personId).execute();
    } else {
      // Updates fill in what the file has; empty cells never erase existing data. Old values go to the audit log.
      const before = (await tx.selectFrom('person').selectAll().where('id', '=', personId!).forUpdate().executeTakeFirstOrThrow()) as unknown as Record<string, unknown>;
      const next: Record<string, string | null> = { first_name: person.firstName, last_name: person.lastName, company_name: person.companyName, gender: person.gender, birth_date: person.birthDate, email: person.email, phone: person.phone, street: person.street, postal_code: person.postalCode, city: person.city, note: person.note, ...(row.country ? { country: person.country } : {}) };
      const set = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== null && v !== before[k]));
      if (Object.keys(set).length) {
        await tx.updateTable('person').set({ ...set, updated_at: new Date() }).where('id', '=', personId!).execute();
        await audit(tx, actor.organizationId, actor, { action: memberId ? 'member.updated' : 'person.updated', entityType: memberId ? 'member' : 'person', entityId: memberId ?? personId!, diff: { ...Object.fromEntries(Object.entries(set).map(([k, v]) => [k, [before[k] ?? null, v]])), source: [null, `import ${runId}`] } });
      }
      // Remember the source on a person matched by another key, so the next run finds it by source id.
      if (r.sourceId && !before.source_id) await tx.updateTable('person').set(source).where('id', '=', personId!).execute();
      await writeCustom(tx, actor, personId!, r.custom, 'patch');
      // Members who already left get no new group memberships; overlapping ones are not duplicated.
      for (const g of left ? [] : groups) {
        const overlap = await tx.selectFrom('group_membership').select('id').where('member_id', '=', memberId!).where('group_id', '=', g).where((eb) => eb.or([eb('valid_to', 'is', null), eb('valid_to', '>=', today)])).executeTakeFirst();
        if (!overlap) await tx.insertInto('group_membership').values({ organization_id: actor.organizationId, member_id: memberId!, group_id: g, valid_from: today, import_run_id: runId }).execute();
      }
    }
    if (r.debtorNumber) await takeOverDebtorNumber(tx, actor, personId!, r.debtorNumber, system);
    if (!memberId) return notes;
    const method = row.paymentMethod ? paymentMethodOf(row.paymentMethod) : null;
    // Direct debit only with a mandate (checked after the mandate below), else the member runs into the debit run without one.
    if (method && method !== 'direct_debit') await tx.updateTable('member').set({ payment_method: method }).where('id', '=', memberId).execute();
    if (exitDate) {
      const done = await tx.updateTable('member').set({ status: left ? 'former' : 'resigned', exit_date: exitDate, notice_date: d(row.noticeDate) ?? (left ? exitDate : today), exit_reason: row.exitReason ?? null, updated_at: new Date() }).where('id', '=', memberId!).where('status', 'in', ['active', 'future']).executeTakeFirst();
      if (Number(done.numUpdatedRows)) await tx.updateTable('group_membership').set({ valid_to: exitDate }).where('member_id', '=', memberId!).where((eb) => eb.or([eb('valid_to', 'is', null), eb('valid_to', '>', exitDate)])).where('valid_from', '<=', exitDate).execute();
    }
    if (row.iban && row.mandateDate) {
      const iban = normalizeIban(row.iban);
      const own = await tx.selectFrom('sepa_mandate').select(['id', 'iban_hash', 'reference']).where('person_id', '=', personId!).where('status', 'in', ['active', 'pending_evidence']).executeTakeFirst();
      const foreignRef = row.mandateReference ? await tx.selectFrom('sepa_mandate').select('person_id').where('organization_id', '=', actor.organizationId).where('reference', '=', row.mandateReference).executeTakeFirst() : undefined;
      if (left) notes.push('Ausgetreten: Das Mandat wird nicht übernommen.');
      else if (own && own.iban_hash === blindIndex(iban)) {
        // Already there: nothing to do.
      } else if (own) notes.push(`Hat schon ein Mandat (${own.reference}); es wird nicht ersetzt.`);
      else if (foreignRef && foreignRef.person_id !== personId) notes.push(`Mandatsreferenz ${row.mandateReference} gehört schon jemand anderem; Mandat nicht übernommen.`);
      else if (!foreignRef) {
        // Signed mandates from the old system stay valid; the creditor ID and reference are kept, so debits continue as recurring.
        const number = (await tx.selectFrom('member').select('membership_number').where('id', '=', memberId!).executeTakeFirstOrThrow()).membership_number;
        const m = await insertMandate(tx, actor, { personId: personId!, memberId: memberId!, membershipNumber: number, today, reference: row.mandateReference, signedOn: d(row.mandateDate)!, accountHolder: row.accountHolder || [row.firstName, row.lastName].filter(Boolean).join(' ') || row.companyName || 'Kontoinhaber', iban, bic: row.bic ?? null, type: 'recurrent', pendingEvidence: false });
        await tx.updateTable('sepa_mandate').set({ import_run_id: runId, first_collected: true, imported_first_collected: true, imported_from: system }).where('id', '=', m.id).execute();
        await tx.updateTable('member').set({ payment_method: 'direct_debit' }).where('id', '=', memberId!).execute();
      }
    }
    if (method === 'direct_debit') {
      const live = await tx.selectFrom('sepa_mandate').select('id').where('person_id', '=', personId!).where('status', 'in', ['active', 'pending_evidence']).executeTakeFirst();
      if (live) await tx.updateTable('member').set({ payment_method: 'direct_debit' }).where('id', '=', memberId).execute();
      else notes.push('Zahlungsart Lastschrift, aber kein gültiges Mandat: Die Zahlungsart bleibt, wie sie ist.');
    }
    return notes;
  }

  // DATEV runs share import_run but live under /ledger/imports; every caller here filters them out.
  const toRunDto = (r: { id: string; kind: 'members' | 'datev' | 'mandates' | 'fees'; file_name: string | null; preset: string | null; counts: unknown; created_at: Date; rolled_back_at: Date | null }) => ({ id: r.id, kind: r.kind as 'members' | 'mandates' | 'fees', fileName: r.file_name, preset: r.preset, counts: r.counts as Record<string, number>, createdAt: r.created_at.toISOString(), rolledBackAt: r.rolled_back_at?.toISOString() ?? null });

  app.get('/imports', { schema: { tags, summary: 'Bisherige Importe', response: { 200: z.array(runDto) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'imports', 'read');
    return (await db.selectFrom('import_run').selectAll().where('organization_id', '=', actor.organizationId).where('kind', 'in', ['members', 'mandates', 'fees']).orderBy('created_at', 'desc').execute()).map(toRunDto);
  });

  app.post('/imports/:id/rollback', { schema: { tags, summary: 'Import rückgängig machen (nur solange nichts darauf aufbaut; Änderungen an vorhandenen Mitgliedern und übernommene Debitornummern bleiben)', params: z.object({ id: z.uuid() }), body: z.object({}).optional(), response: { 200: runDto } } }, async (req) => {
    const actor = requireActor(req);
    guard(actor);
    const run = await db.transaction().execute(async (tx) => {
      // A fee run changes fee inputs: the fee lock comes first, as everywhere else.
      const peek = await tx.selectFrom('import_run').select('kind').where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).executeTakeFirst();
      if (peek?.kind === 'fees') {
        requireClubWide(actor, 'fees', 'write');
        await lockFees(tx, actor.organizationId);
      }
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${actor.organizationId}`}))`.execute(tx);
      const run = await tx.selectFrom('import_run').selectAll().where('id', '=', req.params.id).where('organization_id', '=', actor.organizationId).where('kind', 'in', ['members', 'mandates', 'fees']).forUpdate().executeTakeFirst();
      if (!run) throw notFound('Import');
      if (run.rolled_back_at) throw new Problem(409, 'rolled-back', 'Dieser Import ist schon rückgängig gemacht.');
      // A fee run that committed between the peek and the lock was not seen above: no fee lock, no rights check yet.
      if (run.kind === 'fees' && peek?.kind !== 'fees') {
        requireClubWide(actor, 'fees', 'write');
        throw new Problem(409, 'retry', 'Der Import lief gerade noch.', 'Versuch es noch einmal.');
      }
      if (run.kind === 'fees') {
        const ofRun = tx.selectFrom('fee_assignment').select('id').where('import_run_id', '=', run.id);
        const used = await tx.selectFrom('fee_assignment').innerJoin('member', 'member.id', 'fee_assignment.member_id').innerJoin('person', 'person.id', 'member.person_id').select(['person.last_name', 'person.first_name', 'person.company_name'])
          .where('fee_assignment.import_run_id', '=', run.id)
          .where((eb) => eb.or([eb.exists(eb.selectFrom('assessment').select('id').whereRef('assessment.assignment_id', '=', 'fee_assignment.id')), eb.exists(eb.selectFrom('fee_adjustment').select('id').whereRef('fee_adjustment.assignment_id', '=', 'fee_assignment.id'))]))
          .executeTakeFirst();
        if (used) throw new Problem(409, 'has-dependents', 'Der Import lässt sich nicht mehr zurücknehmen.', `Für ${[used.last_name ?? used.company_name, used.first_name].filter(Boolean).join(', ')} wurde schon abgerechnet, pausiert oder ermäßigt.`);
        const removed = await tx.deleteFrom('fee_assignment').where('id', 'in', ofRun).executeTakeFirst();
        const after = await tx.updateTable('import_run').set({ rolled_back_at: new Date() }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
        await audit(tx, actor.organizationId, actor, { action: 'import.rolled_back', entityType: 'import_run', entityId: run.id, diff: { feeAssignments: [Number(removed.numDeletedRows), 0] } });
        return after;
      }
      // Deleting mandates needs the same rights as importing them (mandate runs, and member runs with an IBAN column).
      if (run.kind === 'mandates' || (await tx.selectFrom('sepa_mandate').select('id').where('import_run_id', '=', run.id).executeTakeFirst())) mandateGuard(actor);
      const members = tx.selectFrom('member').select('id').where('import_run_id', '=', run.id);
      const persons = tx.selectFrom('person').select('id').where('import_run_id', '=', run.id);
      const groupsOfRun = tx.selectFrom('club_group').select('id').where('import_run_id', '=', run.id);
      // Name what depends on the imported records. Anything this list misses still fails safely (foreign key → 409).
      const blockers: [string, () => Promise<unknown>][] = [
        ['Rechnungen', () => tx.selectFrom('invoice').select('id').where((eb) => eb.or([eb('recipient_person_id', 'in', persons), eb('member_id', 'in', members)])).executeTakeFirst()],
        ['Beitragszuordnungen', () => tx.selectFrom('fee_assignment').select('id').where('member_id', 'in', members).executeTakeFirst()],
        ['Abrechnungen', () => tx.selectFrom('assessment').select('id').where('member_id', 'in', members).executeTakeFirst()],
        ['Lastschriften', () => tx.selectFrom('collection_item').select('id').where('mandate_id', 'in', tx.selectFrom('sepa_mandate').select('id').where((eb) => eb.or([eb('person_id', 'in', persons), eb('import_run_id', '=', run.id)]))).executeTakeFirst()],
        ['später erfasste Mandate', () => tx.selectFrom('sepa_mandate').select('id').where('person_id', 'in', persons).where((eb) => eb.or([eb('import_run_id', 'is', null), eb('import_run_id', '!=', run.id)])).executeTakeFirst()],
        ['später erfasste Gruppenmitgliedschaften', () => tx.selectFrom('group_membership').select('id').where((eb) => eb.or([eb('member_id', 'in', members), eb('group_id', 'in', groupsOfRun)])).where((eb) => eb.or([eb('import_run_id', 'is', null), eb('import_run_id', '!=', run.id)])).executeTakeFirst()],
        ['Untergruppen der neuen Gruppen', () => tx.selectFrom('club_group').select('id').where('parent_id', 'in', groupsOfRun).executeTakeFirst()],
        ['Beitragsläufe der neuen Gruppen', () => tx.selectFrom('fee_run').select('id').where('group_id', 'in', groupsOfRun).executeTakeFirst()],
        ['Haushalte', () => tx.selectFrom('household').select('id').where('payer_person_id', 'in', persons).executeTakeFirst()],
        ['Terminrückmeldungen', () => tx.selectFrom('participation').select('id').where('member_id', 'in', members).executeTakeFirst()],
        ['E-Mails', () => tx.selectFrom('delivery').select('id').where('person_id', 'in', persons).executeTakeFirst()],
        ['Dateien', () => tx.selectFrom('file').select('id').where('member_id', 'in', members).executeTakeFirst()],
        ['Änderungswünsche', () => tx.selectFrom('change_request').select('id').where('member_id', 'in', members).executeTakeFirst()],
        ['Aufnahmeanträge', () => tx.selectFrom('application').select('id').where('member_id', 'in', members).executeTakeFirst()],
      ];
      for (const [label, check] of blockers) if (await check()) throw new Problem(409, 'has-dependents', 'Der Import lässt sich nicht mehr zurücknehmen.', `Darauf bauen schon ${label} auf.`);
      await tx.deleteFrom('group_membership').where('import_run_id', '=', run.id).execute();
      await tx.deleteFrom('sepa_mandate').where('import_run_id', '=', run.id).execute();
      await tx.deleteFrom('member').where('import_run_id', '=', run.id).execute();
      await tx.deleteFrom('person').where('import_run_id', '=', run.id).execute();
      await tx.deleteFrom('club_group').where('import_run_id', '=', run.id).execute();
      const after = await tx.updateTable('import_run').set({ rolled_back_at: new Date() }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'import.rolled_back', entityType: 'import_run', entityId: run.id });
      return after;
    });
    return toRunDto(run);
  });
  // ---------- Fee assignments from Netxp (B-spec netxp-import, part 2) ----------

  const feeGuard = (actor: Actor) => {
    guard(actor);
    requireClubWide(actor, 'fees', 'write');
  };
  const feeRow = (r: { line: number; action: 'create' | 'update' | 'skip' | 'error'; name: string; messages: string[] }) => ({ line: r.line, action: r.action, name: r.name, messages: r.messages });
  const feePreviewDto = z.object({ fees: z.array(feeSummaryDto), rows: z.array(rowResult), counts: countsDto, planHash: z.string(), alreadyImportedAt: z.string().nullable() });

  app.post('/imports/fees/preview', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Beitragszuordnungen aus der Netxp-Mitgliederliste probelaufen lassen: listet die Beitragsarten der Datei, schreibt nichts', body: feeImportInput, response: { 200: feePreviewDto } } }, async (req) => {
    const actor = requireActor(req);
    feeGuard(actor);
    const p = await planFees(db, actor, req.body, readTable(req.body.content));
    const sha = createHash('sha256').update(req.body.content).digest('hex');
    const earlier = await db.selectFrom('import_run').select('created_at').where('organization_id', '=', actor.organizationId).where('kind', '=', 'fees').where('file_sha256', '=', sha).where('rolled_back_at', 'is', null).orderBy('created_at', 'desc').executeTakeFirst();
    return { fees: p.fees, counts: p.counts, planHash: p.planHash, alreadyImportedAt: earlier?.created_at.toISOString() ?? null, rows: p.planned.map(feeRow) };
  });

  app.post('/imports/fees', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Beitragszuordnungen übernehmen, wie im Probelauf gezeigt: am Stichtag laufende Beiträge, abgerechnet erst ab dem Stichtag, ohne Aufnahmegebühr', body: feeImportInput.extend({ planHash: z.string().max(100) }), response: { 201: runDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    feeGuard(actor);
    const result = await db.transaction().execute(async (tx) => {
      // Fee lock first (fees/lock.ts), then the import lock; the plan is recomputed under both and must match the dry run.
      await lockFees(tx, actor.organizationId);
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${actor.organizationId}`}))`.execute(tx);
      const p = await planFees(tx, actor, req.body, readTable(req.body.content));
      if (p.planHash !== req.body.planHash) throw new Problem(409, 'plan-changed', 'Datei oder Einstellungen haben sich seit dem Probelauf geändert.', 'Starte den Probelauf neu.');
      const run = await tx.insertInto('import_run').values({ organization_id: actor.organizationId, kind: 'fees', file_name: req.body.fileName ?? null, file_sha256: createHash('sha256').update(req.body.content).digest('hex'), preset: 'netxp', created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      for (const r of p.planned) {
        if (r.action !== 'create') continue;
        await sql`savepoint import_row`.execute(tx);
        try {
          await applyFees(tx, actor, run.id, r);
          await sql`release savepoint import_row`.execute(tx);
        } catch (err) {
          await sql`rollback to savepoint import_row`.execute(tx);
          r.action = 'error';
          r.messages = [err instanceof Problem ? `${err.message} ${err.detail ?? ''}`.trim() : 'Die Datenbank hat die Zuordnung abgelehnt.'];
        }
      }
      const c = { create: 0, update: 0, skip: 0, error: 0 };
      for (const x of p.planned) c[x.action]++;
      const after = await tx.updateTable('import_run').set({ counts: JSON.stringify({ ...c, assignments: p.planned.filter((x) => x.action === 'create').reduce((n, x) => n + x.assignments.length, 0) }) }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'import.fees', entityType: 'import_run', entityId: run.id, diff: { counts: [null, c], file: [null, req.body.fileName ?? null], cutover: [null, req.body.cutover] } });
      return { run: after, rows: p.planned };
    });
    reply.status(201);
    return { ...toRunDto(result.run), rows: result.rows.filter((r) => r.action === 'error' || r.messages.length).map(feeRow) };
  });

  // ---------- Campai acceptance report (M11) ----------

  app.post('/imports/campai/report', { bodyLimit: MAX_BYTES * 5, schema: { tags, summary: 'Abnahmebericht: Kontrollsummen aus Campai-Exporten (Mitglieder, Debitoren, Mandate, Abos, offene Posten) neben den Zahlen in OpenVerein (schreibt nichts)', body: campaiReportInput, response: { 200: campaiReportDto } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'imports', 'read');
    requirePermission(actor, 'members', 'read');
    if (scopeOf(actor, 'members', 'read') !== null) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Der Abnahmebericht zählt den ganzen Verein.', { permission: 'members:read (ganzer Verein)' });
    // Each section reads its own finance module: mandates, fee assignments, open invoices.
    if (req.body.members || req.body.mandates) requireClubWide(actor, 'sepa', 'read');
    if (req.body.subscriptions) requireClubWide(actor, 'fees', 'read');
    if (req.body.openItems) requireClubWide(actor, 'invoices', 'read');
    return campaiReport(db, actor.organizationId, await orgToday(db, actor.organizationId), req.body);
  });

  // ---------- Payers and mandates (M03, M04) ----------

  const mandateTargetEnum = z.enum(Object.keys(MANDATE_TARGETS) as [MandateTarget, ...MandateTarget[]]);
  const mandateImportInput = z.object({
    fileName: z.string().max(200).optional(),
    content: z.string().max(MAX_BYTES, 'Die Datei ist größer als 5 MB.'),
    mapping: z.record(z.string(), mandateTargetEnum.nullable()).optional(),
    /** shown on each mandate as „übernommen aus …“ */
    source: z.string().trim().min(1).max(40).default('Campai'),
    planHash: z.string().max(100).optional(),
  });
  const mandatePreviewDto = previewDto.omit({ mapping: true, newGroups: true }).extend({ mapping: z.record(z.string(), mandateTargetEnum.nullable()) });

  type MandateRow = Partial<Record<MandateTarget, string>>;
  interface PlannedMandate {
    line: number;
    action: 'create' | 'update' | 'skip' | 'error';
    name: string;
    messages: string[];
    personId?: string;
    memberId?: string;
    debtorNumber?: number;
    mandate?: { reference: string; signedOn: string; iban: string; bic: string | null; accountHolder: string; status: 'active' | 'pending_evidence' | 'final' | 'revoked'; used: boolean; lastCollected: string | null };
  }

  /** „Folgelastschrift“, RCUR, ja … → used; „Erstlastschrift“, FRST, nein … → not used yet; empty → unknown. */
  const parseSequence = (v: string): boolean | null | 'bad' => {
    const s = v.trim().toLowerCase();
    if (!s) return null;
    if (['rcur', 'folgelastschrift', 'folge', 'wiederkehrend', 'ja', 'genutzt', 'used', 'true', '1'].includes(s)) return true;
    if (['frst', 'erstlastschrift', 'erst', 'nein', 'neu', 'unused', 'false', '0'].includes(s)) return false;
    return 'bad';
  };
  const STATUS_WORDS: Record<string, 'active' | 'pending_evidence' | 'final' | 'revoked'> = { aktiv: 'active', active: 'active', gueltig: 'active', final: 'final', fnal: 'final', beendet: 'final', abgeschlossen: 'final', widerrufen: 'revoked', revoked: 'revoked', inaktiv: 'revoked', unterschriftfehlt: 'pending_evidence', pending: 'pending_evidence', ausstehend: 'pending_evidence' };

  const mandateGuard = (actor: Actor) => {
    guard(actor);
    requirePermission(actor, 'sepa', 'write');
    if (restrictedFields(actor).has('iban')) throw new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', 'Du darfst keine IBAN sehen, also auch nicht importieren.', { permission: 'members.field.iban' });
  };

  /** Checks every row against the rules the database and the bank enforce; nothing is replaced, duplicates are refused. */
  async function planMandates(q: Db, actor: Actor, body: z.infer<typeof mandateImportInput>) {
    const { headers, rows: table } = readTable(body.content);
    const mapping = body.mapping ?? suggestMapping<MandateTarget>(headers, MANDATE_TARGETS);
    const today = await orgToday(q, actor.organizationId);
    const org = await q.selectFrom('organization').select('creditor_id').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const ownCreditor = org.creditor_id?.replace(/\s+/g, '').toUpperCase() ?? null;
    const seenRefs = new Set<string>();
    const seenNumbers = new Map<number, string>();
    const seenLive = new Set<string>();
    const planned: PlannedMandate[] = [];
    for (const { cells, line } of table) {
      const row: MandateRow = {};
      headers.forEach((h, j) => {
        const t = mapping[h];
        if (t && cells[j]?.trim()) row[t] = cells[j]!.trim();
      });
      const errors: string[] = [];
      const notes: string[] = [];
      let debtorNumber: number | undefined;
      if (row.debtorNumber) {
        const n = /^\d{1,9}$/.test(row.debtorNumber) ? Number(row.debtorNumber) : 0;
        if (n > 0 && n <= MAX_DEBTOR) debtorNumber = n;
        else errors.push(n ? `Debitornummer ${n} ist zu groß: Übernommen werden höchstens acht Ziffern, damit neue Debitornummern frei bleiben.` : `Debitornummer „${row.debtorNumber}“ ist keine Zahl (höchstens acht Ziffern).`);
      }
      // Who pays: by debtor number (already taken over) or by membership number.
      const byDebtor = debtorNumber ? await q.selectFrom('debtor').select('person_id').where('organization_id', '=', actor.organizationId).where('number', '=', debtorNumber).executeTakeFirst() : undefined;
      const byMember = row.membershipNumber ? await q.selectFrom('member').select(['id', 'person_id']).where('organization_id', '=', actor.organizationId).where('membership_number', '=', row.membershipNumber).executeTakeFirst() : undefined;
      if (byDebtor && byMember && byDebtor.person_id !== byMember.person_id) errors.push(`Debitornummer ${debtorNumber} gehört schon einer anderen Person als Mitglied ${row.membershipNumber}.`);
      const personId = byMember?.person_id ?? byDebtor?.person_id;
      if (!personId && !errors.length) errors.push(row.membershipNumber ? `Kein Mitglied mit Nummer ${row.membershipNumber}.` : debtorNumber ? `Keine Person mit Debitornummer ${debtorNumber}; gib die Mitgliedsnummer mit an.` : 'Mitgliedsnummer oder Debitornummer fehlt.');
      const person = personId ? await q.selectFrom('person').leftJoin('debtor', 'debtor.person_id', 'person.id').leftJoin('member', 'member.person_id', 'person.id').select(['person.kind', 'person.first_name', 'person.last_name', 'person.company_name', 'person.anonymised_at', 'debtor.number', 'member.id as member_id']).where('person.id', '=', personId).executeTakeFirst() : undefined;
      const name = person ? (person.kind === 'organisation' ? (person.company_name ?? '') : [person.last_name, person.first_name].filter(Boolean).join(', ')) : row.accountHolder || `Zeile ${line}`;
      if (person?.anonymised_at) errors.push('Die Person ist anonymisiert.');
      // Debtor numbers: kept as they are, never changed, unique in the club.
      let setNumber: number | undefined;
      if (debtorNumber && person && !byDebtor) {
        if (person.number !== null) errors.push(`Hat schon die Debitornummer ${person.number}; sie bleibt fest.`);
        else if (seenNumbers.has(debtorNumber) && seenNumbers.get(debtorNumber) !== personId) errors.push(`Debitornummer ${debtorNumber} kommt in der Datei für zwei Personen vor.`);
        else if (await q.selectFrom('debtor').select('person_id').where('organization_id', '=', actor.organizationId).where('number', '=', debtorNumber).executeTakeFirst()) errors.push(`Debitornummer ${debtorNumber} ist schon vergeben.`);
        else setNumber = debtorNumber;
      }
      // The mandate, if the row has one.
      let mandate: PlannedMandate['mandate'];
      if (row.iban || row.mandateReference || row.mandateDate) {
        const iban = row.iban ? normalizeIban(row.iban) : '';
        const signedOn = row.mandateDate ? parseDate(row.mandateDate) : null;
        const lastCollected = row.lastCollected ? parseDate(row.lastCollected) : null;
        const bic = row.bic ? row.bic.replace(/\s+/g, '').toUpperCase() : null;
        const accountHolder = row.accountHolder || [person?.first_name, person?.last_name].filter(Boolean).join(' ') || person?.company_name || '';
        if (!row.iban) errors.push('IBAN fehlt.');
        else if (!isValidIban(iban)) errors.push('IBAN ist ungültig.');
        if (bic && !isValidBic(bic)) errors.push(`BIC „${row.bic}“ ist ungültig.`);
        if (!row.mandateReference) errors.push('Mandatsreferenz fehlt.');
        else if (!/^[A-Za-z0-9/?:().,'+ -]{1,35}$/.test(row.mandateReference)) errors.push('Mandatsreferenz hat mehr als 35 Zeichen oder Zeichen außerhalb des SEPA-Zeichensatzes.');
        if (!row.mandateDate) errors.push('Datum der Unterschrift fehlt.');
        else if (!signedOn) errors.push(`Unterschrieben am „${row.mandateDate}“ ist kein Datum.`);
        else if (signedOn > today) errors.push('Das Mandat ist auf einen Tag in der Zukunft datiert.');
        if (row.lastCollected && !lastCollected) errors.push(`Letzte Lastschrift „${row.lastCollected}“ ist kein Datum.`);
        if (lastCollected && signedOn && lastCollected < signedOn) errors.push('Die letzte Lastschrift liegt vor der Unterschrift.');
        if (accountHolder.length < 2 || accountHolder.length > 70) errors.push('Kontoinhaber:in fehlt oder ist länger als 70 Zeichen.');
        // A mandate continues only under the creditor ID it was signed for.
        if (row.creditorId) {
          const cid = row.creditorId.replace(/\s+/g, '').toUpperCase();
          if (!isValidCreditorId(cid)) errors.push(`Gläubiger-ID „${row.creditorId}“ ist ungültig.`);
          else if (!ownCreditor) errors.push('Der Verein hat noch keine Gläubiger-ID. Trag sie unter Einstellungen → Verein ein (dieselbe wie bisher), dann starte den Probelauf neu.');
          else if (cid !== ownCreditor) errors.push(`Das Mandat gehört zur Gläubiger-ID ${cid}, der Verein zieht mit ${ownCreditor} ein. Mit einer anderen Gläubiger-ID läuft es nicht einfach weiter.`);
        }
        const seq = row.sequence ? parseSequence(row.sequence) : null;
        if (seq === 'bad') errors.push(`Sequenz „${row.sequence}“ ist unbekannt (FRST/Erstlastschrift oder RCUR/Folgelastschrift).`);
        const statusKey = (row.mandateStatus ?? 'aktiv').toLowerCase().replace(/[^a-z]/g, '');
        const status = STATUS_WORDS[statusKey];
        if (!status) errors.push(`Mandatsstatus „${row.mandateStatus}“ ist unbekannt (aktiv, final, widerrufen, Unterschrift fehlt).`);
        // Unknown counts as used: the bank already knows a mandate taken over from another system.
        const used = seq === true || seq === null ? true : !!lastCollected;
        if (seq === false && lastCollected) errors.push('Sequenz sagt Erstlastschrift, aber es gibt schon eine letzte Lastschrift.');
        if (row.mandateReference && !errors.length) {
          const ref = row.mandateReference;
          if (seenRefs.has(ref)) errors.push(`Mandatsreferenz ${ref} kommt in der Datei doppelt vor.`);
          else if (await q.selectFrom('sepa_mandate').select('id').where('organization_id', '=', actor.organizationId).where('reference', '=', ref).executeTakeFirst()) errors.push(`Mandatsreferenz ${ref} gibt es schon; sie wird nicht doppelt angelegt.`);
          const live = status === 'active' || status === 'pending_evidence';
          if (live && personId) {
            const own = await q.selectFrom('sepa_mandate').select('reference').where('person_id', '=', personId).where('status', 'in', ['active', 'pending_evidence']).executeTakeFirst();
            if (own) errors.push(`Hat schon ein gültiges Mandat (${own.reference}); es wird nicht ersetzt.`);
            else if (seenLive.has(personId)) errors.push('Die Datei hat für diese Person zwei gültige Mandate.');
          }
          if (!errors.length) {
            seenRefs.add(ref);
            if (live && personId) seenLive.add(personId);
            mandate = { reference: ref, signedOn: signedOn!, iban, bic, accountHolder, status: status!, used: used || !!lastCollected, lastCollected };
            if (status === 'pending_evidence') notes.push('Unterschrift fehlt: Das Mandat wird erst eingezogen, wenn die Unterschrift vorliegt.');
            if (status === 'final' || status === 'revoked') notes.push('Wird als früheres Mandat übernommen und nicht eingezogen.');
          }
        }
      }
      if (errors.length) {
        planned.push({ line, action: 'error', name, messages: [...errors, ...notes] });
        continue;
      }
      if (setNumber) seenNumbers.set(setNumber, personId!);
      const action = mandate ? 'create' : setNumber ? 'update' : 'skip';
      if (action === 'skip') notes.push('Nichts zu übernehmen.');
      planned.push({ line, action, name, messages: notes, personId, memberId: person?.member_id ?? undefined, debtorNumber: setNumber, mandate });
    }
    const c = { create: 0, update: 0, skip: 0, error: 0 };
    for (const p of planned) c[p.action]++;
    const planHash = createHash('sha256').update(JSON.stringify(['mandates', body.content, mapping, body.source, planned.map((p) => [p.line, p.action, p.personId ?? null])])).digest('hex').slice(0, 32);
    return { headers, mapping, unmapped: headers.filter((h) => !mapping[h]), planned, counts: c, planHash };
  }

  app.post('/imports/mandates/preview', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Zahler:innen mit Debitornummer und SEPA-Mandaten aus dem bisherigen System probelaufen lassen (schreibt nichts)', body: mandateImportInput, response: { 200: mandatePreviewDto } } }, async (req) => {
    const actor = requireActor(req);
    mandateGuard(actor);
    const p = await planMandates(db, actor, req.body);
    const sha = createHash('sha256').update(req.body.content).digest('hex');
    const earlier = await db.selectFrom('import_run').select('created_at').where('organization_id', '=', actor.organizationId).where('file_sha256', '=', sha).where('rolled_back_at', 'is', null).orderBy('created_at', 'desc').executeTakeFirst();
    return { headers: p.headers, mapping: p.mapping, unmapped: p.unmapped, counts: p.counts, planHash: p.planHash, alreadyImportedAt: earlier?.created_at.toISOString() ?? null, rows: p.planned.map(({ line, action, name, messages }) => ({ line, action, name, messages })) };
  });

  app.post('/imports/mandates', { bodyLimit: MAX_BYTES * 2, schema: { tags, summary: 'Debitornummern und SEPA-Mandate übernehmen, wie im Probelauf gezeigt: Referenz und Unterschriftsdatum bleiben, genutzte Mandate laufen als Folgelastschrift weiter', body: mandateImportInput.extend({ planHash: z.string().max(100) }), response: { 201: runDto } } }, async (req, reply) => {
    const actor = requireActor(req);
    mandateGuard(actor);
    const result = await db.transaction().execute(async (tx) => {
      await sql`select pg_advisory_xact_lock(hashtext(${`import:${actor.organizationId}`}))`.execute(tx);
      // Debtor numbers are handed out under this lock too (ov_assign_debtor_number locks the same counter row).
      await lockDebtorCounter(tx, actor.organizationId);
      const p = await planMandates(tx, actor, req.body);
      if (p.planHash !== req.body.planHash) throw new Problem(409, 'plan-changed', 'Datei oder Einstellungen haben sich seit dem Probelauf geändert.', 'Starte den Probelauf neu.');
      const run = await tx.insertInto('import_run').values({ organization_id: actor.organizationId, kind: 'mandates', file_name: req.body.fileName ?? null, file_sha256: createHash('sha256').update(req.body.content).digest('hex'), preset: req.body.source, created_by: actor.userId }).returningAll().executeTakeFirstOrThrow();
      const today = await orgToday(tx, actor.organizationId);
      for (const r of p.planned) {
        if (r.action !== 'create' && r.action !== 'update') continue;
        await sql`savepoint import_row`.execute(tx);
        try {
          if (r.debtorNumber) await takeOverDebtorNumber(tx, actor, r.personId!, r.debtorNumber, req.body.source);
          if (r.mandate) {
            const m = r.mandate;
            await tx.insertInto('sepa_mandate').values({
              organization_id: actor.organizationId, person_id: r.personId!, reference: m.reference, signed_on: m.signedOn, account_holder: m.accountHolder,
              iban_encrypted: encrypt(m.iban), iban_hash: blindIndex(m.iban), iban_last4: m.iban.slice(-4), bic: m.bic, type: 'recurrent', status: m.status,
              first_collected: m.used, last_collected_on: m.lastCollected, imported_first_collected: m.used, imported_last_collected_on: m.lastCollected, revoked_on: m.status === 'revoked' ? (m.lastCollected ?? today) : null, revoke_reason: m.status === 'revoked' ? `Widerrufen in ${req.body.source}` : null,
              import_run_id: run.id, imported_from: req.body.source,
            }).execute();
            if (m.status === 'active' && r.memberId) await tx.updateTable('member').set({ payment_method: 'direct_debit', updated_at: new Date() }).where('id', '=', r.memberId).execute();
            await audit(tx, actor.organizationId, actor, { action: 'mandate.imported', entityType: 'member', entityId: r.memberId ?? null, diff: { reference: [null, m.reference], status: [null, m.status], signedOn: [null, m.signedOn], sequence: [null, m.used ? 'RCUR' : 'FRST'], source: [null, req.body.source], iban: ['•••', '•••'] } });
          }
          await sql`release savepoint import_row`.execute(tx);
        } catch (err) {
          await sql`rollback to savepoint import_row`.execute(tx);
          r.action = 'error';
          r.messages = [err instanceof Problem ? `${err.message} ${err.detail ?? ''}`.trim() : 'Die Datenbank hat die Zeile abgelehnt.'];
        }
      }
      const c = { create: 0, update: 0, skip: 0, error: 0 };
      for (const x of p.planned) c[x.action]++;
      const after = await tx.updateTable('import_run').set({ counts: JSON.stringify(c) }).where('id', '=', run.id).returningAll().executeTakeFirstOrThrow();
      await audit(tx, actor.organizationId, actor, { action: 'import.mandates', entityType: 'import_run', entityId: run.id, diff: { counts: [null, c], file: [null, req.body.fileName ?? null], source: [null, req.body.source] } });
      return { run: after, rows: p.planned };
    });
    reply.status(201);
    return { ...toRunDto(result.run), rows: result.rows.filter((r) => r.action === 'error' || r.messages.length).map(({ line, action, name, messages }) => ({ line, action, name, messages })) };
  });

};

/** Short code for a new group from its letters, unique within the club (admins can rename). */
function shortCode(name: string, taken: Set<string>) {
  const letters = name.normalize('NFD').replace(/[^A-Za-z]/g, '').toUpperCase().slice(0, 3) || 'GRP';
  for (let n = 1; ; n++) {
    const code = n === 1 ? letters : `${letters}${n}`;
    if (!taken.has(code)) {
      taken.add(code);
      return code;
    }
  }
}
