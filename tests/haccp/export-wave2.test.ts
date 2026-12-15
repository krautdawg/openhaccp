import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ensureDue } from '../../src/server/haccp/due.ts';
import { recordEntry, type EntryInput } from '../../src/server/haccp/entries.ts';
import { recordSensorEntry } from '../../src/server/haccp/sensorEntries.ts';
import { loadExport } from '../../src/server/haccp-export/data.ts';
import { sheetXml } from '../../src/server/haccp-export/xlsx.ts';
import { packTemplate } from '../../src/server/packs/index.ts';
import { inspectionDoc } from '../../src/server/pdf/inspection.ts';
import { isValueField, templateDefinition } from '../../src/shared/haccp/fields.ts';
import { readXlsx } from '../../src/shared/xlsx.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
// Tomorrow: dues exist only for windows after the templates were created (now).
const DAY = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
const DEC = { from: DAY, to: DAY };
const deDay = `${DAY.slice(8, 10)}.${DAY.slice(5, 7)}.${DAY.slice(0, 4)}`;
const at = (hhmm: string) => new Date(`${DAY}T${hhmm}:00Z`);

async function clock<T>(when: Date, fn: () => Promise<T>) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(when);
  try {
    return await fn();
  } finally {
    vi.useRealTimers();
  }
}

/**
 * December: a sensor completes the fridge due, a phone sends an entry with a clock 10 minutes ahead, an incident, an
 * audit with two findings, a sensor alarm, and one entry at the branch with a formula-like note.
 */
async function december() {
  await ensureDue(ctx.db, k.org, DAY);
  const due = await ctx.db.selectFrom('check_due').select('id').where('equipment_id', '=', k.equipment.fridge).where('template_id', '=', k.templates.chill).where('due_on', '=', DAY).executeTakeFirstOrThrow();
  const source = await ctx.db.selectFrom('sensor_source').selectAll().where('id', '=', k.sensor).executeTakeFirstOrThrow();
  const reading = (await ctx.db.insertInto('sensor_reading').values({ organization_id: k.org, source_id: source.id, measured_at: at('07:00'), value: 3.5 }).returning('id').executeTakeFirstOrThrow()).id;
  await clock(at('07:01'), () => ctx.db.transaction().execute((tx) => recordSensorEntry(tx, source, { id: reading, measured_at: at('07:00'), value: 3.5 }, due.id)));

  const owner = await actorOf(ctx.db, k.users.owner);
  await clock(at('08:00'), () => recordEntry(ctx.db, owner, { templateId: k.templates.chill, equipmentId: k.equipment.mince, values: { temp: 1.5 }, performedAt: at('08:05').toISOString() }, undefined, { fromSync: { skewMs: 600_000, deviceId: 'tablet-kueche', queuedAt: at('08:00').toISOString() } }));

  const incident = (await ctx.db.selectFrom('check_template').select('id').where('organization_id', '=', k.org).where('key', '=', 'incident').executeTakeFirstOrThrow()).id;
  await k.recordAt(at('09:00'), { templateId: incident, values: { kind: 'foreign_body', description: 'Glassplitter in der Salatbar' }, correctiveAction: { key: 'discarded' } });

  const def = templateDefinition.parse(packTemplate('common', 'internal_audit')!.definition);
  const values = Object.fromEntries(def.fields.filter(isValueField).map((f) => [f.key, true])) as EntryInput['values'];
  values.floors_walls = false;
  values.dishwasher = false;
  await k.recordAt(at('10:00'), { templateId: k.auditTemplate, values });

  await ctx.db.insertInto('sensor_alarm').values({ organization_id: k.org, source_id: k.sensor, kind: 'limit', opened_at: at('12:30'), since: at('12:00'), peak_value: 9.5 }).execute();

  await k.recordAt(at('13:00'), { templateId: k.templates.chill, equipmentId: k.branchFridge, values: { temp: 4 }, note: '=HYPERLINK("x")' });
}

beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
  await december();
});

const docOf = async (siteId?: string) => inspectionDoc(await loadExport(ctx.db, k.org, { ...DEC, includeStaff: false, siteId }), { number: '2026-0001', createdAt: new Date(), createdBy: 'Erika Mustermann' });

describe('inspection PDF, wave 2', () => {
  it('lists incidents, findings and sensor alarms in their own sections and marks sensor and offline entries', async () => {
    const doc = await docOf();
    const section = (h: string) => doc.sections.find((s) => s.heading === h)!;
    expect(section('Vorfälle').rows).toEqual([expect.objectContaining({ kind: 'Fremdkörper gefunden', description: 'Glassplitter in der Salatbar', action: 'Ware entsorgt' })]);
    expect(section('Vorfälle').flagged!.has(0)).toBe(true);
    expect(JSON.stringify(section('Abweichungen').rows)).not.toContain('Glassplitter');
    expect(section('Mängel').rows.map((r) => r.state)).toEqual([`Offen am ${deDay}`, `Offen am ${deDay}`]);
    expect(section('Fühler-Alarme').rows).toEqual([expect.objectContaining({ kind: 'Grenzwert überschritten', peak: '9,5 °C', end: 'Noch offen' })]);

    // Two sites: one block of template tables per site, the note in its own column.
    const mainChill = section('Imbiss am Markt · Kühltemperatur');
    expect(mainChill.rows.map((r) => r.marks)).toEqual(['Fühler', 'offline erfasst; Gerätezeit weicht ab (+10 min)']);
    expect(section('Filiale Bahnhof · Kühltemperatur').rows).toEqual([expect.objectContaining({ note: '=HYPERLINK("x")' })]);
    expect(doc.sections[0]!.rows.find((r) => r.k === 'Standorte')!.v).toBe('Imbiss am Markt, Filiale Bahnhof');
  });

  it('limits PDF and inspector link to one site', async () => {
    const doc = await docOf(k.sites.branch);
    const text = JSON.stringify(doc);
    expect(doc.sections.some((s) => s.heading === 'Kühltemperatur')).toBe(true);
    expect(doc.sections.some((s) => s.heading.startsWith('Imbiss am Markt'))).toBe(false);
    expect(text).not.toContain('Glassplitter');
    expect(doc.sections.find((s) => s.heading === 'Kühltemperatur')!.rows).toHaveLength(1);
    expect(doc.sections.find((s) => s.heading === 'Mängel')!.rows).toEqual([]);

    const pdf = await k.as('owner').post('/exports/inspection.pdf', { ...DEC, siteId: k.sites.branch });
    expect(pdf.status).toBe(200);
    expect((await k.as('owner').post('/exports/inspection.pdf', { ...DEC, siteId: crypto.randomUUID() })).status).toBe(422);

    const link = await k.as('owner').post('/exports/inspector-links', { label: 'Kontrolle Bahnhof', ...DEC, validDays: 7, siteId: k.sites.branch });
    expect(link.status).toBe(201);
    expect(link.body.link).toMatchObject({ siteId: k.sites.branch, siteName: 'Filiale Bahnhof' });
    const view = await ctx.app.inject({ method: 'GET', url: `/api/v1/inspect/${link.body.token}` });
    const v = view.json();
    expect(v.site).toBe('Filiale Bahnhof');
    expect(v.entries.map((e: { site: string }) => e.site)).toEqual(['Filiale Bahnhof']);
    expect(v.incidents).toEqual([]);

    const all = (await ctx.app.inject({ method: 'GET', url: `/api/v1/inspect/${(await k.as('owner').post('/exports/inspector-links', { label: 'Alles', ...DEC, validDays: 7 })).body.token}` })).json();
    expect(all.site).toBeNull();
    expect(all.incidents).toHaveLength(1);
    expect(all.findings).toHaveLength(2);
    expect(all.sensorAlarms).toHaveLength(1);
    expect(all.entries.flatMap((e: { marks: string[] }) => e.marks)).toEqual(expect.arrayContaining(['Fühler', 'offline erfasst']));
  });
});

describe('CSV and XLSX', () => {
  /** CSV text of a cell as the XLSX shows it: German dates and decimal commas, defused formulas restored. */
  const asCsv = (c: string) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}:\d{2}))?$/.exec(c);
    if (m) return `${m[3]}.${m[2]}.${m[1]}${m[4] ? ` ${m[4]}` : ''}`;
    return /^-?\d+\.\d+$/.test(c) ? c.replace('.', ',') : c;
  };
  const csvCells = (line: string) => [...line.matchAll(/(?:^|;)("(?:[^"]|"")*"|[^;]*)/g)].map((m) => m[1]!.replace(/^"([\s\S]*)"$/, '$1').replace(/""/g, '"').replace(/^'(?=[=+\-@])/, ''));

  it('gives the same rows and columns, with site, area, note, capture and clock offset, and audits the XLSX', async () => {
    const csv = (await k.as('owner').get(`/exports/checks.csv?from=${DEC.from}&to=${DEC.to}`)).body as string;
    const lines = csv.slice(1).trim().split('\r\n').map(csvCells);
    const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/exports/checks.xlsx?from=${DEC.from}&to=${DEC.to}`, headers: { cookie: k.cookies.owner } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toContain('spreadsheetml');
    const sheet = await readXlsx(res.rawPayload.buffer.slice(res.rawPayload.byteOffset, res.rawPayload.byteOffset + res.rawPayload.byteLength) as ArrayBuffer);
    expect(sheet.length).toBe(lines.length);
    sheet.forEach((row, i) => expect(row.map(asCsv)).toEqual(lines[i]!.slice(0, row.length)));
    // Messzeit came back through the date style, so it is a date cell.
    expect(sheet[1]![1]).toMatch(new RegExp(`^${DAY} \\d{2}:\\d{2}$`));

    const head = lines[0]!;
    const col = (name: string) => head.indexOf(name);
    const offline = lines.find((l) => l[col('Erfassung')] === 'offline erfasst')!;
    expect(offline[col('Gerätezeit-Abweichung (min)')]).toBe('10');
    expect(offline[col('Standort')]).toBe('Imbiss am Markt');
    expect(offline[col('Bereich')]).toBe('Kühlraum');
    expect(offline[col('Temperatur (°C)')]).toBe('1,5');
    expect(lines.find((l) => l[col('Erfassung')] === 'Fühler')).toBeDefined();

    const ev = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'export.csv').orderBy('at').execute();
    expect(ev.map((e) => (e.diff as { format?: string }).format ?? 'csv')).toEqual(['csv', 'xlsx']);
  });

  it('keeps formula-like text as text and filters by site', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/exports/checks.xlsx?from=${DEC.from}&to=${DEC.to}&siteId=${k.sites.branch}`, headers: { cookie: k.cookies.owner } });
    const sheet = await readXlsx(res.rawPayload.buffer.slice(res.rawPayload.byteOffset, res.rawPayload.byteOffset + res.rawPayload.byteLength) as ArrayBuffer);
    expect(sheet).toHaveLength(2);
    expect(sheet[1]![sheet[0]!.indexOf('Bemerkung')]).toBe('=HYPERLINK("x")');
    const csv = (await k.as('owner').get(`/exports/checks.csv?from=${DEC.from}&to=${DEC.to}&siteId=${k.sites.branch}`)).body as string;
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);

    // Cell types: numbers as numbers, text inline (never a formula), times with the date-time style.
    const xml = sheetXml(['a', 'b', 'c'], [[4.5, '=1+1', { date: '2026-12-01', time: '08:00' }]]);
    expect(xml).toContain('<c r="A2"><v>4.5</v></c>');
    expect(xml).toContain('<c r="B2" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(xml).not.toContain('<f>');
    expect(xml).toMatch(/<c r="C2" s="2"><v>46357\.333/);
  });
});
