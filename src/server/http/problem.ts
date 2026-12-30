import { BRAND } from '../../shared/brand.ts';
import type { FastifyError, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors } from 'fastify-type-provider-zod';
import { msgIf } from '../lang/index.ts';
import { PROBLEM_TEXTS } from '../lang/catalog/problems.ts';
import type { UiLang } from '../../shared/lang.ts';

/** RFC 9457 problem details. `type` URIs are stable identifiers, titles are German. */
export class Problem extends Error {
  readonly status: number;
  readonly type: string;
  readonly detail?: string;
  readonly extra?: Record<string, unknown>;
  constructor(status: number, type: string, title: string, detail?: string, extra?: Record<string, unknown>) {
    super(title);
    this.status = status;
    this.type = type;
    this.detail = detail;
    this.extra = extra;
  }
}

export const unauthorized = () => new Problem(401, 'unauthorized', 'Bitte melde Dich an.');
export const forbidden = (permission: string) =>
  new Problem(403, 'forbidden', 'Dafür fehlt Dir die Berechtigung.', `Benötigt: ${permission}`, { permission });
export const notFound = (what = 'Eintrag') => new Problem(404, 'not-found', `${what} nicht gefunden.`);
/** A route whose handler a later build step fills in (it already checks permissions and validates its input). */
export const notImplemented = () => new Problem(501, 'not-implemented', 'Das ist noch nicht gebaut.', 'Diese Funktion folgt in Kürze.');
export const conflict = (detail: string) => new Problem(409, 'conflict', 'Konflikt mit vorhandenen Daten.', detail);

const base = BRAND.problemBase;

/** Safe German messages for known constraints; modules add theirs. */
export const CONSTRAINT_MESSAGES: Record<string, string> = {
  app_user_email_key: 'Es gibt schon ein Konto mit dieser E-Mail-Adresse.',
  ledger_account_organization_id_number_key: 'Diese Kontonummer gibt es schon.',
  assembly_board_group: 'Eine Vorstandssitzung braucht die eingeladene Gruppe.',
  assembly_closed: 'Die Versammlung ist abgeschlossen; das Protokoll wird nicht mehr geändert.',
  article_name_active: 'Einen Artikel mit diesem Namen gibt es schon.',
  job_one_active: 'Diese Aufgabe läuft schon. Warte, bis sie fertig ist.',
  donation_on_receipt: 'Diese Spende steht auf einer gültigen Zuwendungsbestätigung. Storniere zuerst die Bestätigung.',
  donation_receipt_item_live: 'Für diese Spende gibt es schon eine gültige Zuwendungsbestätigung.',
  donation_receipt_frozen: 'Ausgestellte Zuwendungsbestätigungen werden nicht geändert, nur einmal storniert.',
  receipt_frozen: 'Der Beleg ist bezahlt und gebucht. Korrigiere mit Storno der Zahlung.',
  equipment_name_key: 'Ein Gerät mit diesem Namen gibt es schon.',
  site_name_key: 'Einen Standort mit diesem Namen gibt es schon.',
  area_name_key: 'Einen Bereich mit diesem Namen gibt es an diesem Standort schon.',
  supplier_name_key: 'Einen Lieferanten mit diesem Namen gibt es schon.',
  dish_name_key: 'Ein Gericht mit diesem Namen gibt es schon.',
  label_ingredient_name_key: 'Eine Zutat mit diesem Namen gibt es schon.',
  label_recipe_name_key: 'Ein Rezept mit diesem Namen gibt es schon.',
  ledger_period_locked: 'Dieser Zeitraum ist abgeschlossen (GoBD). Buchungen und Zahlungen mit diesem Datum sind gesperrt.',
};

const EXACT = new Map(PROBLEM_TEXTS);
const escapeRe = (s: string) => s.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
// Texts with {placeholders}: the German as a pattern, the parts it captured are filled into the English.
const PATTERNS = PROBLEM_TEXTS.filter(([de]) => /\{\w+\}/.test(de)).map(([de, en]) => {
  const names = [...de.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!);
  const re = new RegExp(`^${de.split(/\{\w+\}/).map(escapeRe).join('(.+?)')}$`, 's');
  return { re, names, en };
});

/** A German problem text in the language asked for; texts not in the list stay German (user data, unknown). */
export function problemText(lang: UiLang, text: string): string {
  if (lang === 'de') return text;
  const exact = EXACT.get(text);
  if (exact !== undefined) return exact;
  for (const p of PATTERNS) {
    const m = p.re.exec(text);
    if (!m) continue;
    // Nouns inside the text are translated, also in a list; names of ingredients and quoted words are the user's own.
    const vars = Object.fromEntries(p.names.map((n, i) => [n, /^(ingredient|word|signs)$/.test(n) ? m[i + 1]! : (EXACT.get(m[i + 1]!) ?? m[i + 1]!.split(', ').map((w) => EXACT.get(w) ?? w).join(', '))]));
    return p.en.replace(/\{(\w+)\}/g, (all, n: string) => vars[n] ?? all);
  }
  return text;
}

export function sendProblem(reply: FastifyReply, p: Problem, instance?: string) {
  // English requests get the catalog text of this problem code where there is one (suite-landing-mcp-english §4),
  // else the translation of the German text from catalog/problems.ts. Type URIs and field keys never change.
  const lang = reply.request?.uiLang ?? 'de';
  const title = (lang === 'en' && msgIf('en', `problem.${p.type}.title`)) || problemText(lang, p.message);
  const detail = (lang === 'en' && p.detail !== undefined && msgIf('en', `problem.${p.type}.detail`)) || (p.detail === undefined ? undefined : problemText(lang, p.detail));
  const extra = lang === 'en' && Array.isArray(p.extra?.errors)
    ? { ...p.extra, errors: (p.extra.errors as { message?: unknown }[]).map((e) => (typeof e?.message === 'string' ? { ...e, message: problemText(lang, e.message) } : e)) }
    : p.extra;
  return reply
    .status(p.status)
    .type('application/problem+json')
    .header('content-language', lang)
    .send({ type: base + p.type, title, status: p.status, detail, instance, ...extra });
}

/** Path of the first text or key with a NUL character or a lone surrogate, without the leading part; null when there is none. */
export function unstorable(input: Record<string, unknown>): string | null {
  const bad = /\0|\p{Cs}/u;
  // A list instead of recursion: a deeply nested body must not exhaust the stack.
  const todo: [string[], unknown][] = Object.values(input).map((v) => [[], v]);
  for (let next = todo.pop(); next; next = todo.pop()) {
    const [path, v] = next;
    if (typeof v === 'string' && bad.test(v)) return path.join('.');
    if (!v || typeof v !== 'object' || Buffer.isBuffer(v)) continue;
    for (const [k, x] of Object.entries(v)) {
      if (bad.test(k)) return path.join('.');
      todo.push([path.length < 6 ? [...path, k] : path, x]);
    }
  }
  return null;
}

/** An error for the log: what PostgreSQL adds about the values (detail, where, hint, message of data errors) stays out. */
export function loggable(err: unknown) {
  const e = err as { severity?: string; code?: string; message?: string; stack?: string; table?: string; column?: string; constraint?: string; routine?: string };
  if (!e?.severity || !e.code) return err;
  const data = /^2[23]/.test(e.code);
  return { type: 'DatabaseError', code: e.code, table: e.table, column: e.column, constraint: e.constraint, routine: e.routine, message: data ? 'data error' : e.message, stack: e.stack?.slice(e.stack.search(/\n\s+at /) + 1) };
}

export function errorHandler(err: FastifyError, req: FastifyRequest, reply: FastifyReply) {
  if (err instanceof Problem) return sendProblem(reply, err, req.url);
  if (hasZodFastifySchemaValidationErrors(err)) {
    const errors = err.validation.map((v) => ({ field: v.instancePath.replace(/^\//, '').replaceAll('/', '.'), message: v.message }));
    return sendProblem(reply, new Problem(400, 'validation', 'Die Eingaben sind nicht gültig.', undefined, { errors }), req.url);
  }
  // Postgres unique / exclusion / check violations are user-facing conflicts, not crashes.
  // The raw database detail can contain submitted values, so it is logged, never returned.
  const pg = err as { code?: string; constraint?: string };
  if (pg.code === '23505' || pg.code === '23P01' || pg.code === '23514') {
    req.log.info({ constraint: pg.constraint, code: pg.code }, 'constraint violation');
    return sendProblem(reply, conflict(CONSTRAINT_MESSAGES[pg.constraint ?? ''] ?? 'Diese Angaben kollidieren mit einem vorhandenen Eintrag.'), req.url);
  }
  // A row still referenced elsewhere: a conflict for the user, never a crash.
  if (pg.code === '23503') {
    req.log.info({ constraint: pg.constraint, code: pg.code }, 'foreign key violation');
    return sendProblem(reply, conflict('Darauf bauen noch andere Daten auf.'), req.url);
  }
  if (err.statusCode && err.statusCode < 500) {
    return sendProblem(reply, new Problem(err.statusCode, 'http-' + err.statusCode, err.message), req.url);
  }
  req.log.error({ err: loggable(err) });
  return sendProblem(reply, new Problem(500, 'internal', 'Da ist etwas schiefgegangen.'), req.url);
}
