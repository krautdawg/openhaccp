import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sql, type Expression } from 'kysely';
import { z } from 'zod';
import { proposeExitDate } from '../../shared/dates.ts';
import {
  bulkBody,
  displayName,
  bulkResult,
  date,
  memberCreate,
  memberDetail as memberDetailSchema,
  memberList,
  memberListQuery,
  memberPatch,
  postalCodeProblem,
  resignBody,
  terminationPreview,
  STATUS_LABEL,
  type MemberListItem,
  type MemberStatus,
} from '../../shared/members.ts';
import { audit, diffOf } from '../audit.ts';
import { emailHash } from '../mail/worker.ts';
import { assertGroup, BULK_INLINE_MAX, bulkModule, memberBulk } from '../members/bulk.ts';
import { jobDto, jobSchema } from './jobs.ts';
import { lockFees } from '../fees/lock.ts';
import { memberListPdf, vcard } from '../members/lists.ts';
import { membershipCertificate } from '../members/certificate.ts';
import { requireActor } from '../auth/session.ts';
import type { Db } from '../db.ts';
import { forbidden, Problem } from '../http/problem.ts';
import { nextNumber } from '../members/numbers.ts';
import { applyScope, currentGroups, loadMemberRow, memberColumns, memberDetail, orgToday, toListItem } from '../members/query.ts';
import { statusForJoin } from '../members/status.ts';
import { endWithMembership, exitDates, restoreAfterRevoke, terminationPreview as terminationPreviewFor, type TerminationEnded } from '../members/termination.ts';
import { fieldsFor, seesSensitive, writeCustom } from '../members/custom.ts';
import { assertIfMatch, setETag, versionOf } from '../http/concurrency.ts';
import { customText } from '../../shared/customFields.ts';
import { PAYMENT_METHOD_LABEL } from '../../shared/fees.ts';
import { can, requirePermission, restrictedFields, scopeOf, type Actor } from '../policy.ts';
import { decrypt, maskIban } from '../crypto.ts';

const idParam = z.object({ id: z.uuid() });
const tags = ['members'];

/** camelCase person fields from the API to snake_case columns. */
const PERSON_COLUMNS = {
  kind: 'kind',
  firstName: 'first_name',
  lastName: 'last_name',
  companyName: 'company_name',
  birthDate: 'birth_date',
  gender: 'gender',
  email: 'email',
  phone: 'phone',
  street: 'street',
  postalCode: 'postal_code',
  city: 'city',
  country: 'country',
  preferredChannel: 'preferred_channel',
  note: 'note',
  einvoiceFormat: 'einvoice_format',
  buyerReference: 'buyer_reference',
  einvoiceAddress: 'einvoice_address',
  vatId: 'vat_id',
} as const;

function personValues(body: Record<string, unknown>) {
  const out: Record<string, unknown> = {};
  for (const [api, col] of Object.entries(PERSON_COLUMNS)) if (body[api] !== undefined) out[col] = body[api];
  return out;
}

/** A user may not write a field their roles hide from them. */
function assertWritable(actor: Actor, body: Record<string, unknown>) {
  const hidden = restrictedFields(actor);
  for (const [api, col] of Object.entries(PERSON_COLUMNS)) {
    if (body[api] !== undefined && hidden.has(col)) throw forbidden(`members.field.${col}`);
  }
}

/** People of the club whose e-mail address is blocked after a bounce or by hand (the hash is computed here, not in SQL). */
async function undeliverablePeople(db: Db, organizationId: string) {
  const blocked = new Set((await db.selectFrom('suppression').select('email_hash').where('organization_id', '=', organizationId).where('reason', 'in', ['bounce', 'manual']).execute()).map((x) => x.email_hash));
  if (!blocked.size) return [];
  const people = await db.selectFrom('person').select(['id', 'email']).where('organization_id', '=', organizationId).where('email', 'is not', null).execute();
  return people.filter((p) => p.email!.trim() && blocked.has(emailHash(p.email!))).map((p) => p.id);
}

const listFilter = async (db: Db, q: z.infer<typeof memberListQuery>, actor: Actor, today: string) => {
  // The e-mail facet reveals addresses (field right) and delivery problems (communication); see listQuery for the others.
  if (q.email && restrictedFields(actor).has('email')) throw forbidden('members.field.email');
  if (q.email === 'undeliverable' && !can(actor, 'communication', 'read')) throw forbidden('communication:read');
  const undeliverable = q.email === 'present' || q.email === 'undeliverable' ? await undeliverablePeople(db, actor.organizationId) : [];
  return listQuery(q, actor, today, undeliverable)(db);
};

const listQuery = (q: z.infer<typeof memberListQuery>, actor: Actor, today: string, undeliverable: string[]) => (db: Db) => {
  let query = db
    .selectFrom('member')
    .innerJoin('person', 'person.id', 'member.person_id')
    .where('member.organization_id', '=', actor.organizationId)
    .where(applyScope(actor, today, 'read'));
  const statuses = q.status ? ([] as MemberStatus[]).concat(q.status) : null;
  if (statuses) query = query.where('member.status', 'in', statuses);
  // An exit range is about former members: it includes them.
  else if (!q.includeFormer && !q.exitFrom && !q.exitTo) query = query.where('member.status', 'not in', ['former', 'rejected']);
  if (q.groupId) {
    query = query.where(
      sql<boolean>`exists (select 1 from group_membership gm where gm.member_id = member.id and gm.group_id = ${q.groupId}
        and gm.valid_from <= ${today}::date and (gm.valid_to is null or gm.valid_to >= ${today}::date))`,
    );
  }
  // Facets reveal what they filter on: each needs the right to see that data (403, never a silently wider list).
  if ((q.ageFrom !== undefined || q.ageTo !== undefined) && restrictedFields(actor).has('birth_date')) throw forbidden('members.field.birth_date');
  // A money facet also narrows the list to that module's scope, so it never answers for members outside it.
  for (const [on, m] of [[q.mandate, 'sepa'], [q.openBalance, 'invoices'], [q.paymentMethod, 'fees'], [q.fee, 'fees']] as const) {
    if (!on) continue;
    requirePermission(actor, m, 'read');
    query = query.where(applyScope(actor, today, 'read', m));
  }
  // Facets combine with AND; ages are completed years on today's date (members without birth date drop out).
  if (q.paymentMethod) query = query.where('member.payment_method', '=', q.paymentMethod);
  if (q.ageFrom !== undefined) query = query.where(sql<boolean>`person.birth_date <= (${today}::date - make_interval(years => ${q.ageFrom}))`);
  if (q.ageTo !== undefined) query = query.where(sql<boolean>`person.birth_date > (${today}::date - make_interval(years => ${q.ageTo + 1}))`);
  if (q.joinFrom) query = query.where('member.join_date', '>=', q.joinFrom);
  if (q.joinTo) query = query.where('member.join_date', '<=', q.joinTo);
  if (q.exitFrom) query = query.where('member.exit_date', '>=', q.exitFrom);
  if (q.exitTo) query = query.where('member.exit_date', '<=', q.exitTo);
  if (q.mandate) {
    // The household payer's mandate counts for its members, as in the member warnings.
    const has = sql<boolean>`exists (select 1 from sepa_mandate s where s.status = 'active' and s.person_id = coalesce((select h.payer_person_id from household h where h.id = member.household_id), person.id))`;
    query = query.where(q.mandate === 'active' ? has : sql<boolean>`not ${has}`);
  }
  if (q.household) query = query.where('member.household_id', q.household === 'yes' ? 'is not' : 'is', null);
  // present, missing and undeliverable split the members: an address blocked after a bounce counts as undeliverable only.
  const hasEmail = sql<boolean>`nullif(trim(person.email), '') is not null`;
  const blocked = undeliverable.length ? sql<boolean>`person.id = any(${undeliverable}::uuid[])` : sql<boolean>`false`;
  if (q.email === 'present') query = query.where(sql<boolean>`${hasEmail} and not ${blocked}`);
  if (q.email === 'missing') query = query.where(sql<boolean>`not ${hasEmail}`);
  if (q.email === 'undeliverable') query = query.where(blocked);
  if (q.openBalance) query = query.where(sql<boolean>`exists (select 1 from invoice i where (i.member_id = member.id or i.recipient_person_id = person.id) and i.status in ('open', 'partially_paid') and i.kind in ('membership', 'other', 'dunning_fee') and ${invoiceInScope(actor, today)})`);
  if (q.fee === 'active' || q.fee === 'none') {
    // Beitragspflicht = a fee falls due today: some current assignment (main or add-on) of a recurring plan, not
    // paused today, whose effective amount is > 0 — override, else the age bracket matching the age today, else the
    // plan's current base amount, less a reduction running today (as src/server/fees/engine.ts `reduce`). The engine
    // takes age and price at the start of each billing period; this filter takes them today. Household discounts,
    // which only apply on the invoice, are not considered. A one-off plan, or no price version today → no fee.
    const owes = sql<boolean>`exists (
      select 1 from fee_assignment fa
      cross join lateral (
        select pv.amount_cents, pv.age_brackets, pv.interval_months from fee_plan_version pv
        where pv.fee_plan_id = fa.fee_plan_id and pv.valid_from <= ${today}::date
        order by pv.valid_from desc limit 1
      ) v
      cross join lateral (
        select coalesce(
          fa.override_cents,
          (select (b->>'amountCents')::int from jsonb_array_elements(v.age_brackets) b
            where person.birth_date is not null
              and ((extract(year from ${today}::date) - extract(year from person.birth_date))
                   - case when to_char(${today}::date, 'MM-DD') >= to_char(person.birth_date, 'MM-DD') then 0 else 1 end)
                  <= (b->>'upToAge')::int
            order by (b->>'upToAge')::int asc limit 1),
          v.amount_cents
        ) as cents
      ) a
      left join lateral (
        select r.reduction_cents, r.reduction_percent from fee_adjustment r
        where r.assignment_id = fa.id and r.kind = 'reduction' and ${today}::date between r.starts_on and r.ends_on
        order by r.starts_on desc limit 1
      ) red on true
      where fa.member_id = member.id and v.interval_months is not null
        and member.status not in ('applicant', 'rejected') and (member.exit_date is null or member.exit_date >= ${today}::date)
        and greatest(coalesce(fa.first_period_start, fa.valid_from), fa.valid_from) <= ${today}::date and (fa.valid_to is null or fa.valid_to >= ${today}::date)
        and not exists (select 1 from fee_adjustment pa where pa.assignment_id = fa.id and pa.kind = 'pause' and ${today}::date between pa.starts_on and pa.ends_on)
        and case
          when red.reduction_percent is not null then round(a.cents * (100 - red.reduction_percent) / 100.0)
          when red.reduction_cents is not null then greatest(0, a.cents - red.reduction_cents)
          else a.cents
        end > 0
    )`;
    query = query.where(q.fee === 'active' ? owes : sql<boolean>`not ${owes}`);
  } else if (q.fee) {
    // A fee plan id: members with a current assignment (main or add-on) of that plan, regardless of amount.
    query = query.where(sql<boolean>`exists (select 1 from fee_assignment fa where fa.member_id = member.id and fa.fee_plan_id = ${q.fee}::uuid and fa.valid_from <= ${today}::date and (fa.valid_to is null or fa.valid_to >= ${today}::date))`);
  }
  if (q.cf) {
    const [id, value] = [q.cf.slice(0, 36), q.cf.slice(37)];
    const like = `%${value.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
    // Text fields match partly, the others exactly (checkbox: "true"/"false"; multiselect: one of the values).
    query = query.where(sql<boolean>`exists (select 1 from custom_field f where f.id = ${id}::uuid and f.organization_id = member.organization_id and f.archived_at is null and (f.sensitive = false or ${seesSensitive(actor)})
      and case f.type
        when 'text' then person.custom ->> f.id::text ilike ${like}
        when 'multiline' then person.custom ->> f.id::text ilike ${like}
        when 'multiselect' then person.custom -> f.id::text ? ${value}
        else person.custom ->> f.id::text = ${value} end)`);
  }
  if (q.q) {
    const term = q.q.toLowerCase();
    const escaped = term.replace(/[%_\\]/g, (c) => '\\' + c);
    const like = `%${escaped}%`;
    const plain = sql<string>`lower(unaccent(${term}))`;
    const plainLike = sql<string>`'%' || lower(unaccent(${escaped})) || '%'`;
    const name = sql<string>`lower(unaccent(coalesce(person.last_name, '') || ' ' || coalesce(person.first_name, '') || ' ' || coalesce(person.company_name, '')))`;
    const nameRev = sql<string>`lower(unaccent(coalesce(person.first_name, '') || ' ' || coalesce(person.last_name, '')))`;
    const emailVisible = !restrictedFields(actor).has('email');
    query = query.where((eb) =>
      eb.or([
        eb(name, 'like', plainLike),
        eb(nameRev, 'like', plainLike),
        // Typo tolerance via trigram similarity on the full name.
        sql<boolean>`word_similarity(${plain}, ${name}) > 0.5`,
        eb(sql`lower(member.membership_number)`, 'like', like),
        eb(sql`lower(person.city)`, 'like', like),
        ...(emailVisible ? [eb(sql`lower(person.email)`, 'like', like)] : []),
      ]),
    );
  }
  return query;
};

/** Open receivables of the member in the outer query (the same kinds as the open-balance facet). */
const openOfMember = (actor: Actor, today: string) => sql<number>`(select coalesce(sum(i.total_cents - i.paid_cents), 0) from invoice i where (i.member_id = member.id or i.recipient_person_id = member.person_id) and i.status in ('open', 'partially_paid') and i.kind in ('membership', 'other', 'dunning_fee') and ${invoiceInScope(actor, today)})`;

/** Each open invoice of the listed members once, even when it shows on both the child's and the payer's row. */
async function openTotal(db: Db, actor: Actor, today: string, listed: Expression<unknown>) {
  const r = await sql<{ n: string }>`select coalesce(sum(i.total_cents - i.paid_cents), 0) as n from invoice i
    where i.organization_id = ${actor.organizationId} and i.status in ('open', 'partially_paid') and i.kind in ('membership', 'other', 'dunning_fee') and ${invoiceInScope(actor, today)}
      and exists (select 1 from (${listed}) m where m.mid = i.member_id or m.pid = i.recipient_person_id)`.execute(db);
  return Number(r.rows[0]!.n);
}

/**
 * Invoices scope on the invoice's own member: a parent who pays for a child outside the scope must not reveal the
 * child's invoices. An invoice without a member (addressed to a non-member payer) needs a club-wide grant.
 */
function invoiceInScope(actor: Actor, today: string) {
  const groups = scopeOf(actor, 'invoices', 'read');
  if (groups === null) return sql<boolean>`true`;
  return sql<boolean>`exists (select 1 from group_membership gm where gm.member_id = i.member_id and gm.group_id = any(${groups}::uuid[]) and (gm.valid_to is null or gm.valid_to >= ${today}::date - interval '12 months'))`;
}

/** Read access to a finance module, with the second-factor rule requirePermission applies. */
const seesMoney = (actor: Actor, m: 'fees' | 'sepa' | 'invoices') => can(actor, m, 'read') && !(actor.mfa?.required && !actor.mfa.enrolled);
/** IBANs in lists and exports: SEPA read rights, IBAN not restricted, and a second factor set up even where the role does not require one (#164). */
// Fails closed: an actor without second-factor state (API key) sees no IBAN.
// Per grant, not per actor: only grants that read SEPA and do not restrict the IBAN open it, each within its own scope.
const ibanActor = (actor: Actor): Actor => ({ ...actor, grants: actor.grants.filter((g) => g.permissions.sepa && g.permissions.sepa !== 'none' && !g.restricted.includes('iban')) });
const seesIban = (actor: Actor) => seesMoney(actor, 'sepa') && actor.mfa?.enrolled === true && ibanActor(actor).grants.length > 0;
/** The active mandate's encrypted IBAN; the household payer's mandate counts for its members. */
const mandateIban = sql<string | null>`(select s.iban_encrypted from sepa_mandate s where s.status = 'active' and s.person_id = coalesce((select h.payer_person_id from household h where h.id = member.household_id), member.person_id) order by s.signed_on desc limit 1)`;

type ExportMoney = Partial<MemberListItem> & { iban?: string | null };

/** Fee, payment, mandate, IBAN and open amount for the list columns, each only with the right to see it; the export gets the full IBAN. */
async function listMoney(db: Db, actor: Actor, ids: string[], today: string, ibanAs: 'masked' | 'full' | 'none' = 'masked') {
  const out = new Map<string, ExportMoney>(ids.map((id) => [id, {}]));
  if (ids.length === 0) return out;
  const fees = seesMoney(actor, 'fees');
  const sepa = seesMoney(actor, 'sepa');
  const invoices = seesMoney(actor, 'invoices');
  if (!fees && !sepa && !invoices) return out;
  const rows = await db.selectFrom('member').select((eb) => [
    'member.id',
    // Each column only for members inside that module's own scope, not merely the members scope.
    sql<boolean>`${applyScope(actor, today, 'read', 'fees')(eb)}`.as('in_fees'),
    sql<boolean>`${applyScope(actor, today, 'read', 'sepa')(eb)}`.as('in_sepa'),
    sql<boolean>`${applyScope(actor, today, 'read', 'invoices')(eb)}`.as('in_invoices'),
    sql<boolean>`${applyScope(ibanActor(actor), today, 'read', 'sepa')(eb)}`.as('in_iban'),
    'member.payment_method',
    // The main fee running today; the household payer's mandate counts for its members (as in the warnings).
    eb.selectFrom('fee_assignment as a').innerJoin('fee_plan as p', 'p.id', 'a.fee_plan_id').select('p.name').whereRef('a.member_id', '=', 'member.id').where('a.valid_from', '<=', today).where((w) => w.or([w('a.valid_to', 'is', null), w('a.valid_to', '>=', today)])).orderBy('a.is_main', 'desc').orderBy('a.valid_from').limit(1).as('fee_plan'),
    sql<boolean>`exists (select 1 from sepa_mandate s where s.status = 'active' and s.person_id = coalesce((select h.payer_person_id from household h where h.id = member.household_id), member.person_id))`.as('has_mandate'),
    openOfMember(actor, today).as('open_cents'),
    mandateIban.as('iban_encrypted'),
  ]).where('member.id', 'in', ids).execute();
  const iban = sepa && ibanAs !== 'none' && seesIban(actor);
  for (const r of rows) {
    out.set(r.id, {
      ...(fees && r.in_fees ? { feePlan: r.fee_plan ?? null, paymentMethod: r.payment_method } : {}),
      ...(sepa && r.in_sepa ? { mandate: r.has_mandate ? 'active' : 'none' } : {}),
      ...(iban && r.in_iban ? (ibanAs === 'full' ? { iban: r.iban_encrypted ? decrypt(r.iban_encrypted) : null } : { ibanMasked: r.iban_encrypted ? maskIban(decrypt(r.iban_encrypted)) : null }) : {}),
      ...(invoices && r.in_invoices ? { openCents: Number(r.open_cents) } : {}),
    } as ExportMoney);
  }
  return out;
}

export const csvCell = (v: unknown) => {
  let s = v === null || v === undefined ? '' : String(v);
  // Formula injection: spreadsheet software must show these as text.
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[";\n\r]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};

export const memberRoutes: FastifyPluginAsyncZod = async (app) => {
  const { db } = app;

  app.get('/members', { schema: { tags, summary: 'Mitglieder suchen und filtern (ehemalige standardmäßig ausgeblendet)', querystring: memberListQuery, response: { 200: memberList } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const today = await orgToday(db, actor.organizationId);
    // shortcut: the cursor is an opaque offset; switch to keyset pagination if lists grow past ~50k rows.
    const raw = req.query.cursor ? Buffer.from(req.query.cursor, 'base64url').toString() : '0';
    const offset = /^\d{1,9}$/.test(raw) ? Number(raw) : 0;
    const order = { name: ['person.last_name', 'person.first_name', 'person.company_name'], number: ['member.membership_number'], joinDate: ['member.join_date'] }[req.query.sort];
    let query = (await listFilter(db, req.query, actor, today)).select([...memberColumns, sql<number>`count(*) over()`.as('total')]);
    for (const col of order) query = query.orderBy(sql.ref(col), (ob) => ob.asc().nullsLast());
    const rows = await query.orderBy('member.id').limit(req.query.limit).offset(offset).execute();
    const groups = await currentGroups(db, rows.map((r) => r.id), today);
    const hidden = restrictedFields(actor);
    const total = Number(rows[0]?.total ?? (offset === 0 ? 0 : (await (await listFilter(db, req.query, actor, today)).select(sql<number>`count(*)`.as('n')).executeTakeFirstOrThrow()).n));
    const next = offset + rows.length < total ? Buffer.from(String(offset + rows.length)).toString('base64url') : null;
    const money = await listMoney(db, actor, rows.map((r) => r.id), today);
    const openTotalCents = offset === 0 && seesMoney(actor, 'invoices')
      ? await openTotal(db, actor, today, (await listFilter(db, req.query, actor, today)).where(applyScope(actor, today, 'read', 'invoices')).select(['member.id as mid', 'member.person_id as pid']))
      : undefined;
    const fields = await fieldsFor(db, actor);
    const custom = (r: (typeof rows)[number]) => Object.fromEntries(fields.flatMap((f) => { const v = customText(f.type, (r.custom as Record<string, unknown>)[f.id]); return v ? [[f.id, String(v)]] : []; }));
    return { items: rows.map((r) => ({ ...toListItem(r, groups.get(r.id) ?? [], hidden), custom: custom(r), ...money.get(r.id) })), total, nextCursor: next, openTotalCents };
  });

  app.get('/members/ids', { schema: { tags, summary: 'Alle Treffer eines Filters auswählen: IDs (höchstens 5.000) und die ersten fünf Namen zur Bestätigung', querystring: memberListQuery.omit({ cursor: true, limit: true }), response: { 200: z.object({ ids: z.array(z.uuid()), total: z.number(), sample: z.array(z.string()) }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const today = await orgToday(db, actor.organizationId);
    const rows = await (await listFilter(db, { ...req.query, limit: 5000 }, actor, today)).select(['member.id', 'person.kind', 'person.first_name', 'person.last_name', 'person.company_name']).orderBy('person.last_name').orderBy('person.first_name').orderBy('member.id').limit(5001).execute();
    if (rows.length > 5000) throw new Problem(422, 'too-many', 'Mehr als 5.000 Treffer.', 'Grenze den Filter weiter ein.');
    return { ids: rows.map((r) => r.id), total: rows.length, sample: rows.slice(0, 5).map((r) => displayName({ kind: r.kind, firstName: r.first_name, lastName: r.last_name, companyName: r.company_name })) };
  });

  app.get('/members/export.csv', { schema: { tags, summary: 'Gefilterte Mitgliederliste als CSV (UTF-8, Semikolon). Mit columns nur diese Spalten in dieser Reihenfolge (Name immer); Spalten ohne Recht fehlen', querystring: memberListQuery.omit({ cursor: true, limit: true }).extend({ columns: z.string().max(4000).optional() }) } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const today = await orgToday(db, actor.organizationId);
    const hidden = restrictedFields(actor);
    const rows = await (await listFilter(db, { ...req.query, limit: 0 }, actor, today)).select(memberColumns).orderBy('person.last_name').orderBy('person.first_name').execute();
    const groups = await currentGroups(db, rows.map((r) => r.id), today);
    const chosen = req.query.columns?.split(',').filter(Boolean);
    // shortcut: one `in` list of all exported ids; page it if a club exports more than ~30k members at once.
    // Finance data only for finance columns, and IBANs decrypted only when asked for.
    const needsMoney = chosen?.some((k) => ['fee', 'payment', 'open', 'iban'].includes(k));
    const money = needsMoney ? await listMoney(db, actor, rows.map((r) => r.id), today, chosen!.includes('iban') ? 'full' : 'none') : new Map<string, ExportMoney>();
    const m = (r: (typeof rows)[number]) => money.get(r.id);
    type Col = [string, string, (r: (typeof rows)[number]) => unknown];
    // Chosen columns by the list's keys (#164); without a choice, the fixed set as before.
    const byKey: Record<string, Col> = {
      nr: ['Mitgliedsnummer', '', (r) => r.membership_number],
      status: ['Status', '', (r) => STATUS_LABEL[r.status]],
      email: ['E-Mail', 'email', (r) => r.email],
      phone: ['Telefon', 'phone', (r) => r.phone],
      street: ['Straße', '', (r) => r.street],
      postal: ['PLZ', '', (r) => r.postal_code],
      city: ['Ort', '', (r) => r.city],
      country: ['Land', '', (r) => r.country],
      birth: ['Geburtsdatum', 'birth_date', (r) => r.birth_date],
      join: ['Eintritt', '', (r) => r.join_date],
      exit: ['Austritt', '', (r) => r.exit_date],
      groups: ['Gruppen', '', (r) => (groups.get(r.id) ?? []).map((g) => g.name).join(', ')],
      ...(seesMoney(actor, 'fees') ? { fee: ['Beitrag', '', (r) => m(r)?.feePlan], payment: ['Zahlung', '', (r) => m(r)?.paymentMethod && PAYMENT_METHOD_LABEL[m(r)!.paymentMethod!]] } satisfies Record<string, Col> : {}),
      ...(seesMoney(actor, 'invoices') ? { open: ['Offen (Euro)', '', (r) => m(r)?.openCents !== undefined ? (m(r)!.openCents! / 100).toFixed(2).replace('.', ',') : ''] } satisfies Record<string, Col> : {}),
      ...(seesIban(actor) ? { iban: ['IBAN', 'iban', (r) => m(r)?.iban] } satisfies Record<string, Col> : {}),
      ...Object.fromEntries((await fieldsFor(db, actor)).map((f): [string, Col] => [`custom:${f.id}`, [f.label, '', (r) => customText(f.type, (r.custom as Record<string, unknown>)[f.id])]])),
    };
    const name: Col[] = [['Nachname', '', (r) => r.last_name], ['Vorname', '', (r) => r.first_name], ['Firma', '', (r) => r.company_name]];
    const columns: Col[] = chosen ? [...name, ...[...new Set(chosen)].flatMap((k) => (Object.hasOwn(byKey, k) ? [byKey[k]!] : []))] : [
      ['Mitgliedsnummer', '', (r) => r.membership_number],
      ['Nachname', '', (r) => r.last_name],
      ['Vorname', '', (r) => r.first_name],
      ['Firma', '', (r) => r.company_name],
      ['Status', '', (r) => STATUS_LABEL[r.status]],
      ['E-Mail', 'email', (r) => r.email],
      ['Telefon', 'phone', (r) => r.phone],
      ['Straße', '', (r) => r.street],
      ['PLZ', '', (r) => r.postal_code],
      ['Ort', '', (r) => r.city],
      ['Land', '', (r) => r.country],
      ['Geburtsdatum', 'birth_date', (r) => r.birth_date],
      ['Eintritt', '', (r) => r.join_date],
      ['Austritt', '', (r) => r.exit_date],
      ['Gruppen', '', (r) => (groups.get(r.id) ?? []).map((g) => g.name).join(', ')],
      ...(await fieldsFor(db, actor)).map((f): [string, string, (r: (typeof rows)[number]) => unknown] => [f.label, '', (r) => customText(f.type, (r.custom as Record<string, unknown>)[f.id])]),
    ];
    const visible = columns.filter(([, field]) => !field || !hidden.has(field));
    const lines = [visible.map(([h]) => csvCell(h)).join(';'), ...rows.map((r) => visible.map(([, , get]) => csvCell(get(r))).join(';'))];
    await audit(db, actor.organizationId, actor, { action: 'member.export', entityType: 'member', diff: { filter: req.query, columns: visible.map(([h]) => h), rows: rows.length } });
    reply.header('content-type', 'text/csv; charset=utf-8').header('cache-control', 'private, no-store').header('content-disposition', `attachment; filename="mitglieder-${today}.csv"`);
    return '﻿' + lines.join('\r\n') + '\r\n';
  });

  const exportQuery = memberListQuery.omit({ cursor: true, limit: true });
  async function exportRows(actor: Actor, query: z.infer<typeof exportQuery>) {
    const today = await orgToday(db, actor.organizationId);
    const rows = await (await listFilter(db, { ...query, limit: 0 }, actor, today)).select(memberColumns).orderBy('person.last_name').orderBy('person.first_name').execute();
    const groups = await currentGroups(db, rows.map((r) => r.id), today);
    const org = await db.selectFrom('organization').select('name').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    return { today, rows, groups, org: org.name, hidden: restrictedFields(actor) };
  }

  app.get('/members/export.pdf', { schema: { tags, summary: 'Gefilterte Mitgliederliste als PDF zum Drucken (gesperrte Felder fehlen)', querystring: exportQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const { today, rows, groups, org, hidden } = await exportRows(actor, req.query);
    const pdf = await memberListPdf(
      rows.map((r) => ({
        number: r.membership_number,
        name: displayName({ kind: r.kind, firstName: r.first_name, lastName: r.last_name, companyName: r.company_name }),
        groups: (groups.get(r.id) ?? []).map((g) => g.name).join(', '),
        phone: hidden.has('phone') ? null : r.phone,
        email: hidden.has('email') ? null : r.email,
        address: [r.street, [r.postal_code, r.city].filter(Boolean).join(' ')].filter(Boolean).join(', '),
      })),
      { club: org, title: 'Mitgliederliste', date: today.split('-').reverse().join('.'), showPhone: !hidden.has('phone'), showEmail: !hidden.has('email'), demo: (await db.selectFrom('organization').select('is_demo').where('id', '=', actor.organizationId).executeTakeFirstOrThrow()).is_demo },
    );
    await audit(db, actor.organizationId, actor, { action: 'member.export', entityType: 'member', diff: { format: 'pdf', filter: req.query, rows: rows.length } });
    return reply.header('content-type', 'application/pdf').header('content-disposition', `attachment; filename="mitglieder-${today}.pdf"`).header('cache-control', 'private, no-store').send(pdf);
  });

  app.get('/members/export.vcf', { schema: { tags, summary: 'Gefilterte Mitglieder als vCard 4.0 (eine Datei, gesperrte Felder fehlen)', querystring: exportQuery } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const { today, rows, org, hidden } = await exportRows(actor, req.query);
    const cards = rows.map((r) => vcard({ kind: r.kind, firstName: r.first_name, lastName: r.last_name, companyName: r.company_name, email: hidden.has('email') ? null : r.email, phone: hidden.has('phone') ? null : r.phone, street: r.street, postalCode: r.postal_code, city: r.city, country: r.country, birthDate: hidden.has('birth_date') ? null : r.birth_date, org }));
    await audit(db, actor.organizationId, actor, { action: 'member.export', entityType: 'member', diff: { format: 'vcf', filter: req.query, rows: rows.length } });
    return reply.header('content-type', 'text/vcard; charset=utf-8').header('content-disposition', `attachment; filename="mitglieder-${today}.vcf"`).header('cache-control', 'private, no-store').send(cards.join('\r\n') + '\r\n');
  });

  app.get('/members/exit-proposal', { schema: { tags, summary: 'Austrittsdatum nach der Kündigungsregel des Vereins vorschlagen', querystring: z.object({ noticeDate: date }), response: { 200: z.object({ exitDate: z.string(), rule: z.string() }) } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const org = await db.selectFrom('organization').select(['notice_weeks', 'exit_at']).where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
    const at = { any_day: 'zu jedem Tag', month_end: 'zum Monatsende', quarter_end: 'zum Quartalsende', half_year_end: 'zum Halbjahresende', year_end: 'zum Jahresende' }[org.exit_at];
    return { exitDate: proposeExitDate(req.query.noticeDate, org.notice_weeks, org.exit_at), rule: `${org.notice_weeks} Wochen Frist ${at}` };
  });

  app.get('/members/:id/certificate.pdf', { schema: { tags, summary: 'Mitgliedsbescheinigung als PDF (Stand heute)', params: idParam } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    await loadMemberRow(db, actor, req.params.id, 'read');
    // The birth date appears only for users who may see it.
    const { pdf } = await membershipCertificate(db, actor.organizationId, req.params.id, { birthDate: !restrictedFields(actor).has('birth_date') });
    await audit(db, actor.organizationId, actor, { action: 'member.certificate', entityType: 'member', entityId: req.params.id });
    return reply.header('content-type', 'application/pdf').header('content-disposition', 'attachment; filename="Mitgliedsbescheinigung.pdf"').header('cache-control', 'private, no-store').send(pdf);
  });

  app.get('/members/:id', { schema: { tags, summary: 'Mitglied mit Gruppenverlauf und Zeitleiste (ETag für If-Match)', params: idParam, response: { 200: memberDetailSchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'read');
    const m = await memberDetail(db, actor, req.params.id);
    setETag(reply, m.version);
    return m;
  });

  app.post('/members', { schema: { tags, summary: 'Mitglied anlegen (Person und Mitgliedschaft)', body: memberCreate, response: { 201: memberDetailSchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'write');
    assertWritable(actor, req.body);
    if (req.body.membershipNumber && !can(actor, 'settings', 'write')) throw forbidden('members.number.edit');
    const scope = scopeOf(actor, 'members', 'write');
    if (scope !== null && (req.body.groupIds.length === 0 || req.body.groupIds.some((g) => !scope.includes(g)))) {
      throw new Problem(403, 'out-of-scope', 'Du kannst Mitglieder nur in Deinen eigenen Gruppen anlegen.', 'Wähle mindestens eine Deiner Gruppen.', { permission: 'members:write' });
    }
    const today = await orgToday(db, actor.organizationId);
    const id = await db.transaction().execute((tx) => insertMember(tx, actor, req.body, today, 'member.created', null, true));
    reply.status(201);
    return memberDetail(db, actor, id);
  });

  app.patch(
    '/members/:id',
    { schema: { tags, summary: 'Stammdaten ändern (der Status ändert sich nur über die Aktionen)', params: idParam, body: memberPatch, response: { 200: memberDetailSchema } } },
    async (req) => {
      const actor = requireActor(req);
      requirePermission(actor, 'members', 'write');
      const body = req.body;
      assertWritable(actor, body);
      const { row, today } = await loadMemberRow(db, actor, req.params.id, 'write');
      const postalProblem = postalCodeProblem(body.postalCode ?? row.postal_code, body.country ?? row.country);
      if ((body.postalCode !== undefined || body.country !== undefined) && postalProblem) {
        throw new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors: [{ field: 'postalCode', message: postalProblem }] });
      }
      await db.transaction().execute(async (tx) => {
        // Optimistic concurrency: compare under row locks, so check and write are one step.
        const locked = await tx.selectFrom('member').innerJoin('person', 'person.id', 'member.person_id').select(['member.updated_at as m', 'person.updated_at as p']).where('member.id', '=', row.id).forUpdate().executeTakeFirstOrThrow();
        assertIfMatch(req, versionOf(locked.m, locked.p));
        if (body.custom) await writeCustom(tx, actor, row.person_id, body.custom, 'patch');
        const person = personValues(body);
        if (Object.keys(person).length) {
          const before = await tx.selectFrom('person').selectAll().where('id', '=', row.person_id).forUpdate().executeTakeFirstOrThrow();
          await tx.updateTable('person').set({ ...person, updated_at: new Date() }).where('id', '=', row.person_id).execute();
          await audit(tx, actor.organizationId, actor, { action: 'person.updated', entityType: 'person', entityId: row.person_id, diff: diffOf(before as Record<string, unknown>, person) });
        }
        const memberChange: Record<string, unknown> = {};
        if (body.applicationDate !== undefined) memberChange.application_date = body.applicationDate;
        if (body.joinDate !== undefined && body.joinDate !== row.join_date) {
          if (row.status === 'applicant' || row.status === 'rejected') throw new Problem(400, 'not-admitted', 'Ein Antrag bekommt sein Eintrittsdatum über „Aufnehmen“.');
          memberChange.join_date = body.joinDate;
          if (row.status === 'future' || row.status === 'active') memberChange.status = statusForJoin(body.joinDate, today);
        }
        if (Object.keys(memberChange).length) {
          await tx.updateTable('member').set({ ...memberChange, updated_at: new Date() }).where('id', '=', row.id).execute();
          await audit(tx, actor.organizationId, actor, { action: 'member.updated', entityType: 'member', entityId: row.id, diff: diffOf(row as Record<string, unknown>, memberChange) });
        }
      });
      return memberDetail(db, actor, row.id);
    },
  );

  /** Shared body of the dated status transitions. */
  async function transition(
    actor: Actor,
    id: string,
    allowed: MemberStatus[],
    change: (row: Awaited<ReturnType<typeof loadMemberRow>>['row'], today: string) => Record<string, unknown> & { status: MemberStatus },
    action: string,
    /** runs after the status change in the same transaction; what it returns joins the audit diff */
    after?: (tx: Db, row: Awaited<ReturnType<typeof loadMemberRow>>['row'], values: Record<string, unknown>) => Promise<Record<string, unknown> | void>,
    /** `after` changes fee assignments: take the fee lock before the member lock, in the order fee runs and fee edits use */
    feeLock = false,
  ) {
    requirePermission(actor, 'members', 'write');
    const { row, today } = await loadMemberRow(db, actor, id, 'write');
    await db.transaction().execute(async (tx) => {
      if (feeLock) await lockFees(tx, actor.organizationId);
      // Re-read the status under a row lock: two parallel actions (admit and reject) cannot both pass.
      const locked = await tx.selectFrom('member').select('status').where('id', '=', row.id).forUpdate().executeTakeFirstOrThrow();
      if (!allowed.includes(locked.status)) {
        throw new Problem(409, 'invalid-transition', `Das geht nicht bei Status „${STATUS_LABEL[locked.status]}“.`);
      }
      const values = change({ ...row, status: locked.status }, today);
      await tx.updateTable('member').set({ ...values, updated_at: new Date() }).where('id', '=', row.id).execute();
      const extra = await after?.(tx, row, values);
      await audit(tx, actor.organizationId, actor, { action, entityType: 'member', entityId: row.id, diff: { ...diffOf(row as Record<string, unknown>, values), ...extra } });
    });
  }

  app.get('/members/:id/termination-preview', { schema: { tags, summary: 'Vor dem Speichern einer Kündigung: Austrittstermine nach Satzung und Kulanz, Gründe und was am Austrittsdatum endet', params: idParam, querystring: z.object({ noticeDate: date, exitDate: date.optional() }), response: { 200: terminationPreview } } }, async (req) => {
    const actor = requireActor(req);
    requirePermission(actor, 'members', 'write');
    const { row } = await loadMemberRow(db, actor, req.params.id, 'write');
    return terminationPreviewFor(db, actor, row, req.query.noticeDate, req.query.exitDate);
  });

  app.post('/members/:id/resign', { schema: { tags, summary: 'Kündigung erfassen: Eingang, Austrittsdatum, Grund; beendet die gewählten Gruppen und Beiträge zum Austritt (ohne Auswahl: alle)', params: idParam, body: resignBody, response: { 200: memberDetailSchema } } }, async (req) => {
    const actor = requireActor(req);
    const { noticeDate, exitDate, exitReason } = req.body;
    const { statutory } = await exitDates(db, actor.organizationId, noticeDate);
    await transition(
      actor,
      req.params.id,
      ['active', 'future'],
      (row, today) => {
        if (row.join_date && exitDate < row.join_date) throw new Problem(400, 'exit-before-join', 'Das Austrittsdatum liegt vor dem Eintritt.', undefined, { errors: [{ field: 'exitDate', message: 'Liegt vor dem Eintrittsdatum.' }] });
        return { status: exitDate < today ? 'former' : 'resigned', notice_date: noticeDate, exit_date: exitDate, exit_reason: exitReason };
      },
      'member.resigned',
      // Group memberships and fee assignments end with the membership; what ended is kept for an exact revoke.
      async (tx, row) => {
        const ended = await endWithMembership(tx, actor.organizationId, row.id, exitDate, { groups: req.body.endGroupMembershipIds, fees: req.body.endFeeAssignmentIds });
        await tx.updateTable('member').set({ termination_ended: JSON.stringify(ended) }).where('id', '=', row.id).execute();
        return { endedGroups: ended.groups.length, endedFees: ended.fees.length };
      },
      true,
    );
    const warn = exitDate < statutory ? [`Das Austrittsdatum liegt vor dem frühesten Termin laut Satzung (${statutory}).`] : [];
    return memberDetail(db, actor, req.params.id, warn);
  });

  app.post('/members/:id/withdraw-resignation', { schema: { tags, summary: 'Kündigung zurücknehmen: Gruppen und Beiträge, die die Kündigung beendet hat, laufen wie vorher weiter', params: idParam, body: z.object({}).optional(), response: { 200: memberDetailSchema } } }, async (req) => {
    const actor = requireActor(req);
    await transition(
      actor,
      req.params.id,
      ['resigned'],
      (row, today) => ({ status: statusForJoin(row.join_date!, today), notice_date: null, exit_date: null, exit_reason: null }),
      'member.resignation_withdrawn',
      async (tx, row) => {
        const m = await tx.selectFrom('member').select('termination_ended').where('id', '=', row.id).executeTakeFirstOrThrow();
        await restoreAfterRevoke(tx, actor.organizationId, row.id, row.exit_date!, m.termination_ended as TerminationEnded | null);
        await tx.updateTable('member').set({ termination_ended: null }).where('id', '=', row.id).execute();
      },
      true,
    );
    return memberDetail(db, actor, req.params.id);
  });

  app.post('/members/:id/admit', { schema: { tags, summary: 'Antrag annehmen und Eintrittsdatum setzen', params: idParam, body: z.object({ joinDate: date }), response: { 200: memberDetailSchema } } }, async (req) => {
    const actor = requireActor(req);
    await transition(actor, req.params.id, ['applicant'], (_row, today) => ({ status: statusForJoin(req.body.joinDate, today), join_date: req.body.joinDate }), 'member.admitted');
    return memberDetail(db, actor, req.params.id);
  });

  app.post('/members/:id/reject', { schema: { tags, summary: 'Antrag ablehnen', params: idParam, body: z.object({}).optional(), response: { 200: memberDetailSchema } } }, async (req) => {
    const actor = requireActor(req);
    await transition(actor, req.params.id, ['applicant'], () => ({ status: 'rejected' }), 'member.rejected');
    return memberDetail(db, actor, req.params.id);
  });

  app.post('/members/bulk', { schema: { tags, summary: 'Viele Mitglieder auf einmal ändern: Gruppe hinzufügen oder beenden (members:write), Zahlweise setzen oder Beitrag zuordnen (fees:write). dryRun zeigt die Änderungen je Mitglied, ohne zu speichern. Über 100 Mitglieder als Hintergrundaufgabe, Antwort 202', body: bulkBody, response: { 200: bulkResult, 202: jobSchema } } }, async (req, reply) => {
    const actor = requireActor(req);
    // Fee actions need fee write rights (with the second factor), not member write rights: the treasurer uses them.
    requirePermission(actor, bulkModule(req.body.action), 'write');
    if (req.body.groupId) await assertGroup(db, actor, req.body.groupId);
    if (!req.body.dryRun && req.body.ids.length > BULK_INLINE_MAX) {
      // The selection is frozen now; the job re-checks the starting user's rights and scope when it runs.
      const job = await db.insertInto('job').values({ organization_id: actor.organizationId, kind: 'member_bulk', created_by: actor.userId, token_id: actor.tokenId ?? null, params: JSON.stringify(req.body) }).returningAll().executeTakeFirstOrThrow();
      reply.status(202);
      return jobDto(job);
    }
    return memberBulk(db, actor, req.body);
  });
};

/** Person, membership (number from the pattern) and group memberships in the caller's transaction. */
/** `requireCustom`: only the create form can ask for the club's required custom fields; imports and admitted applications cannot. */
export async function insertMember(tx: Db, actor: Actor, body: z.output<typeof memberCreate>, today: string, action = 'member.created', importRunId: string | null = null, requireCustom = false) {
  const org = await tx.selectFrom('organization').select('member_number_pattern').where('id', '=', actor.organizationId).executeTakeFirstOrThrow();
  const person = await tx
    .insertInto('person')
    .values({ organization_id: actor.organizationId, ...(personValues(body) as { last_name: string }), contact_type: 'member', import_run_id: importRunId })
    .returning('id')
    .executeTakeFirstOrThrow();
  await writeCustom(tx, actor, person.id, body.custom, requireCustom ? 'create' : 'patch');
  const status: MemberStatus = body.joinDate ? statusForJoin(body.joinDate, today) : 'applicant';
  const taken = async (n: string) => !!(await tx.selectFrom('member').select('id').where('organization_id', '=', actor.organizationId).where('membership_number', '=', n).executeTakeFirst());
  const number = body.membershipNumber ?? (await nextNumber(tx, actor.organizationId, 'member', org.member_number_pattern, body.joinDate ?? today, taken));
  const member = await tx
    .insertInto('member')
    .values({
      organization_id: actor.organizationId,
      person_id: person.id,
      membership_number: number,
      status,
      join_date: body.joinDate ?? null,
      application_date: body.applicationDate ?? (status === 'applicant' ? today : null),
      import_run_id: importRunId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  for (const groupId of body.groupIds) {
    await assertGroup(tx, actor, groupId);
    await tx.insertInto('group_membership').values({ organization_id: actor.organizationId, member_id: member.id, group_id: groupId, valid_from: body.joinDate ?? today, import_run_id: importRunId }).execute();
  }
  await audit(tx, actor.organizationId, actor, { action, entityType: 'member', entityId: member.id, diff: { status: [null, status], membershipNumber: [null, number] } });
  return member.id;
}
