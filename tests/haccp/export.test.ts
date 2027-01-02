import { createHash } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { localDay } from '../../src/server/haccp/due.ts';
import { recordEntry } from '../../src/server/haccp/entries.ts';
import { loadExport } from '../../src/server/haccp-export/data.ts';
import { csvCell } from '../../src/server/haccp-export/csv.ts';
import { inspectionDoc } from '../../src/server/pdf/inspection.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
const NOV = { from: '2026-11-01', to: '2026-11-30' };

/** November: one entry later corrected, one saved late, one deviation. December: one entry outside the range. */
async function november() {
  const chill = (temp: number) => ({ templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp, door_seal_ok: true } });
  const first = await k.recordAt('2026-11-10T08:00:00Z', chill(4));
  await k.recordAt('2026-11-11T12:00:00Z', { ...chill(5), performedAt: '2026-11-11T09:00:00Z' });
  await k.recordAt('2026-11-12T08:00:00Z', { ...chill(9.1), correctiveAction: { key: 'adjust' } });
  await k.recordAt('2026-12-02T08:00:00Z', chill(3));
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-11-10T08:20:00Z'));
  try {
    await recordEntry(ctx.db, await actorOf(ctx.db, k.users.owner), { templateId: k.templates.chill, performedAt: '2026-11-10T08:00:00Z', values: { temp: 3.5, door_seal_ok: true } }, { entryId: first.entry.id, reason: 'Komma vergessen' });
  } finally {
    vi.useRealTimers();
  }
}

beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
  await november();
});

describe('inspector PDF', () => {
  it('numbers each export per year and audits range, head hash and checksum', async () => {
    const year = localDay(new Date(), 'Europe/Berlin').slice(0, 4);
    const a = await ctx.app.inject({ method: 'POST', url: '/api/v1/exports/inspection.pdf', headers: { cookie: k.cookies.owner, 'content-type': 'application/json' }, payload: NOV });
    expect(a.statusCode).toBe(200);
    expect(a.headers['content-type']).toBe('application/pdf');
    expect(a.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(a.headers['x-export-number']).toBe(`${year}-0001`);
    const b = await ctx.app.inject({ method: 'POST', url: '/api/v1/exports/inspection.pdf', headers: { cookie: k.cookies.owner, 'content-type': 'application/json' }, payload: NOV });
    expect(b.headers['x-export-number']).toBe(`${year}-0002`);

    const ev = await ctx.db.selectFrom('audit_event').select(['diff', 'actor_label']).where('action', '=', 'export.inspector_pdf').orderBy('at').execute();
    expect(ev).toHaveLength(2);
    const diff = ev[0]!.diff as Record<string, unknown>;
    const head = await ctx.db.selectFrom('check_entry').select(['seq', 'hash']).where('organization_id', '=', k.org).orderBy('seq', 'desc').limit(1).executeTakeFirstOrThrow();
    expect(diff).toMatchObject({ number: `${year}-0001`, from: NOV.from, to: NOV.to, headSeq: head.seq, headHash: head.hash, chainOk: true, sha256: createHash('sha256').update(a.rawPayload).digest('hex') });
    expect(ev[0]!.actor_label).toBe('Erika Mustermann');
  });

  it('shows late and corrected marks, the old value with the reason, deviations and an intact chain', async () => {
    const data = await loadExport(ctx.db, k.org, { ...NOV, includeStaff: true });
    const doc = inspectionDoc(data, { number: '2026-0009', createdAt: new Date(), createdBy: 'Erika Mustermann' });
    const text = JSON.stringify(doc);
    const chill = doc.sections.find((s) => s.heading === 'Kühltemperatur')!;
    expect(chill.rows).toHaveLength(3);
    expect(chill.rows.map((r) => r.marks)).toEqual(['korrigiert (vorher: Temperatur 4,0 °C · Tür schließt dicht Ja; Grund: Komma vergessen)', 'nachgetragen', '']);
    expect(chill.rows[0]!.values).toContain('3,5 °C');
    expect([...chill.flagged!]).toEqual([2]);
    expect(chill.rows[2]!.action).toBe('Regler nachgestellt, in 30 Minuten erneut messen');
    expect(chill.note).toContain('Tier-LMHV');
    expect(doc.sections.find((s) => s.heading === 'Abweichungen')!.rows).toHaveLength(1);
    expect(text).toContain('Kette rechnerisch stimmig: 5 Einträge geprüft');
    expect(text).toContain('Nachweise des Teams');
    expect(text).not.toContain('2026-12-02');
    expect(doc.footer).toContain('Export 2026-0009');
  });

  it('refuses more than 366 days and lets a reader download but not staff', async () => {
    const long = await k.as('owner').post('/exports/inspection.pdf', { from: '2026-01-01', to: '2027-01-02' });
    expect(long.status).toBe(400);
    expect(JSON.stringify(long.body)).toContain('366');
    const ok366 = await ctx.app.inject({ method: 'POST', url: '/api/v1/exports/inspection.pdf', headers: { cookie: k.cookies.reader, 'content-type': 'application/json' }, payload: { from: '2026-01-01', to: '2027-01-01' } });
    expect(ok366.statusCode).toBe(200);
    expect((await k.as('staff').post('/exports/inspection.pdf', NOV)).status).toBe(403);
    const tpl = await k.as('reader').get('/exports/templates');
    expect(tpl.body.map((t: { id: string }) => t.id)).toContain(k.templates.chill);
    expect((await k.as('staff').get('/exports/templates')).status).toBe(403);
    expect((await k.as('owner').post('/exports/inspection.pdf', { ...NOV, templateIds: ['00000000-0000-4000-8000-000000000000'] })).status).toBe(422);
  });
});

describe('CSV', () => {
  it('lists every entry with number, flags, correction reference and hash, and audits the export', async () => {
    const res = await k.as('owner').get(`/exports/checks.csv?from=${NOV.from}&to=${NOV.to}`);
    expect(res.status).toBe(200);
    const csv = res.body as string;
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const lines = csv.slice(1).trim().split('\r\n').map((l) => l.split(';'));
    expect(lines[0]![0]).toBe('Nr.');
    expect(lines.slice(1).map((l) => l[0])).toEqual(['1', '5', '2', '3']);
    const hashes = await ctx.db.selectFrom('check_entry').select(['seq', 'hash']).where('organization_id', '=', k.org).execute();
    for (const l of lines.slice(1)) expect(l.at(-1)).toBe(hashes.find((h) => String(h.seq) === l[0])!.hash);
    const corr = lines.find((l) => l[0] === '5')!;
    expect(corr[11]).toBe('1');
    expect(corr[12]).toBe('Komma vergessen');
    expect(lines.find((l) => l[0] === '1')![13]).toBe('ja');
    expect(lines.find((l) => l[0] === '2')![3]).toBe('ja');
    const ev = await ctx.db.selectFrom('audit_event').select('diff').where('action', '=', 'export.csv').executeTakeFirstOrThrow();
    expect(ev.diff).toMatchObject({ from: NOV.from, to: NOV.to, rows: 4 });
  });

  it('defuses spreadsheet formulas and quotes separators', () => {
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('−18,0 °C')).toBe('−18,0 °C');
  });
});
