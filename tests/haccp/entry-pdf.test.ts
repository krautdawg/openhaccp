import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { isValueField, templateDefinition } from '../../src/shared/haccp/fields.ts';
import { recordEntry } from '../../src/server/haccp/entries.ts';
import { packTemplate } from '../../src/server/packs/index.ts';
import { entryContent, loadEntryDoc } from '../../src/server/pdf/entry.ts';
import { reset, testApp } from '../helpers.ts';
import { actorOf, wave2Org } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof wave2Org>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await wave2Org(ctx);
});

const text = (c: ReturnType<typeof entryContent>) => JSON.stringify(c);
const pdf = (id: string, cookie = k.cookies.reader) => ctx.app.inject({ method: 'GET', url: `/api/v1/record/entries/${id}/pdf`, headers: { cookie } });

describe('entry PDF', () => {
  it('shows the template headings, n/a reasons, failed items as findings, number and hash', async () => {
    const def = templateDefinition.parse(packTemplate('common', 'internal_audit')!.definition);
    const values: Record<string, unknown> = Object.fromEntries(def.fields.filter(isValueField).map((f) => [f.key, true]));
    values.insect_screens = { na: true, reason: 'Keine Fenster' };
    values.floors_walls = false;
    const { entry } = await k.recordAt(new Date(Date.now() - 60_000), { templateId: k.auditTemplate, values, note: 'Begehung mit Lena' }, 'lead');

    const doc = (await loadEntryDoc(ctx.db, k.org, entry.id, false))!;
    const c = entryContent(doc);
    expect(c.title).toBe('Betriebsbegehung');
    expect(c.subtitle).toBe(`Eintrag Nr. ${entry.seq} · Vorlage Version 1`);
    expect(c.result).toBe('Abweichung');
    const headings = def.fields.filter((f) => f.type === 'heading').map((f) => f.label);
    const values_ = c.sections.find((s) => s.heading === 'Werte')!.rows;
    expect(values_.filter((r) => r.subheading).map((r) => r.label)).toEqual(headings);
    expect(text(c)).toContain('trifft nicht zu (Keine Fenster)');
    expect(values_.find((r) => r.flag === 'nicht erfüllt')).toBeTruthy();
    expect(values_.find((r) => r.label === 'Bemerkung')?.value).toBe('Begehung mit Lena');
    expect(c.sections.map((s) => s.heading)).toContain('Mängel aus dieser Begehung (1)');
    expect(c.sections.map((s) => s.heading)).not.toContain('Abweichung');
    const hash = c.sections.find((s) => s.heading === 'Prüfsumme')!.rows;
    expect(hash.map((r) => r.value)).toEqual([String(entry.seq), entry.hash]);

    const res = await pdf(entry.id);
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('application/pdf');
    expect(res.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
  });

  it('marks offline capture and clock skew, and names site and area', async () => {
    const owner = await actorOf(ctx.db, k.users.owner);
    const at = new Date(Date.now() - 10 * 60_000).toISOString();
    const { entry } = await recordEntry(ctx.db, owner, { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4, door_seal_ok: true }, performedAt: at }, undefined, {
      fromSync: { skewMs: -7 * 60_000, deviceId: 'tablet-kueche', queuedAt: at },
    });
    const c = entryContent((await loadEntryDoc(ctx.db, k.org, entry.id, false))!);
    expect(c.marks).toEqual(['offline erfasst', 'Gerätezeit weicht ab (−7 min)']);
    const who = c.sections[0]!.rows;
    expect(who.find((r) => r.label === 'Bereich')?.value).toBe('Kühlraum');
    expect(who.find((r) => r.label === 'Standort')).toBeTruthy();
    const temp = c.sections[1]!.rows.find((r) => r.sub?.includes('Grenzwert'));
    expect(temp?.sub).toMatch(/höchstens 7,0 °C · Grundlage: BfR/);
  });

  it('answers 404 for an entry of another organisation', async () => {
    const { entry } = await k.recordAt(new Date(Date.now() - 60_000), { templateId: k.templates.chill, equipmentId: k.equipment.fridge, values: { temp: 4, door_seal_ok: true } });
    expect((await pdf(entry.id)).statusCode).toBe(200);
    const other = (await ctx.db.insertInto('organization').values({ name: 'Andere' }).returning('id').executeTakeFirstOrThrow()).id;
    // As a database superuser would: the entry table is append-only otherwise.
    await ctx.db.transaction().execute(async (tx) => {
      await sql`set local session_replication_role = replica`.execute(tx);
      await tx.updateTable('check_entry').set({ organization_id: other }).where('id', '=', entry.id).execute();
    });
    expect((await pdf(entry.id)).statusCode).toBe(404);
    expect((await pdf('00000000-0000-4000-8000-000000000000')).statusCode).toBe(404);
  });
});
