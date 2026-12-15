import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { blankFormDoc, loadBlankForm } from '../../src/server/pdf/blank-form.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
const FROM = '2027-01-04'; // a Monday

beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
  await ctx.db.updateTable('check_template').set({ schedule: JSON.stringify({ kind: 'times', times: ['08:00', '16:00'] }) }).where('id', '=', k.templates.chill).execute();
  await ctx.db.insertInto('closed_day').values({ organization_id: k.org, kind: 'dates', date_from: '2027-01-06', date_to: '2027-01-06', reason: 'Inventur' }).execute();
});

describe('paper form', () => {
  it('has one row per day, time and unit over 7 days, and marks the closed day', async () => {
    const doc = blankFormDoc(await loadBlankForm(ctx.db, k.org, { templateId: k.templates.chill, from: FROM, days: 7 }));
    const days = doc.sections.slice(1);
    expect(days).toHaveLength(7);
    // 6 open days × 2 times × 2 fridges
    expect(days.reduce((n, s) => n + s.rows.length, 0)).toBe(24);
    const closed = days.find((s) => s.heading === 'Mittwoch, 06.01.2027')!;
    expect(closed.rows).toEqual([]);
    expect(closed.empty).toContain('Ruhetag');
    expect(days[0]!.rows.map((r) => [r.slot!.trim(), r.eq])).toEqual([['08:00', 'Fleischkühlung'], ['08:00', 'Kühlschrank 1'], ['16:00', 'Fleischkühlung'], ['16:00', 'Kühlschrank 1']]);
    // The limit in every row, with its legal basis on the first section; empty value cells; the hint to record afterwards.
    expect(days[0]!.rows.find((r) => r.eq === 'Kühlschrank 1')!.limit).toBe('höchstens 7,0 °C');
    expect(days[0]!.rows[0]!.f_temp).toBeUndefined();
    expect(days[0]!.columns.map((c) => c.label)).toEqual(['Termin', 'Gemessen um', 'Gerät', 'Temperatur', 'Tür schließt dicht', 'Grenzwert', 'Sofortmaßnahme bei Abweichung', 'Kürzel']);
    const cover = doc.sections[0]!;
    expect(cover.rows.find((r) => r.k === 'Kühlschrank 1')!.v).toMatch(/^höchstens 7,0 °C \(.*VO \(EG\) 852\/2004/);
    expect(cover.note).toContain('nachgetragen');
  });

  it('serves a PDF for chosen units without an audit event, and refuses foreign units and too many days', async () => {
    const owner = k.as('owner');
    const res = await ctx.app.inject({ method: 'GET', url: `/api/v1/exports/blank-form.pdf?templateId=${k.templates.chill}&equipmentIds=${k.equipment.fridge}&from=${FROM}&days=7`, headers: { cookie: k.cookies.owner } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(await ctx.db.selectFrom('audit_event').select('action').where('action', 'like', 'export%').execute()).toEqual([]);
    expect((await owner.get(`/exports/blank-form.pdf?templateId=${k.templates.chill}&equipmentIds=${crypto.randomUUID()}&from=${FROM}&days=7`)).status).toBe(422);
    expect((await owner.get(`/exports/blank-form.pdf?templateId=${k.templates.chill}&from=${FROM}&days=32`)).status).toBe(400);
    expect((await owner.get(`/exports/blank-form.pdf?templateId=${crypto.randomUUID()}&from=${FROM}&days=1`)).status).toBe(422);
    // Readers may print it too.
    expect((await k.as('reader').get(`/exports/blank-form.pdf?templateId=${k.templates.chill}&from=${FROM}&days=1`)).status).toBe(200);
  });
});
