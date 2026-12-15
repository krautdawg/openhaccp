import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { conceptStep } from '../../src/shared/haccp/concept.ts';
import { templateDefinition } from '../../src/shared/haccp/fields.ts';
import { BUSINESS_TYPES } from '../../src/shared/haccp/labels.ts';
import { schedule } from '../../src/shared/haccp/schedule.ts';
import { DEFAULT_PROFILES } from '../../src/server/haccp/limits.ts';
import { PACKS } from '../../src/server/packs/index.ts';
import { client, reset, setupOrganization, testApp, userWithRole } from '../helpers.ts';

const https = /^https:\/\/\S+$/;
const profiles = new Set(DEFAULT_PROFILES.map((p) => p.key));

describe('pack data', () => {
  it('ships one pack per business type', () => {
    expect(PACKS.map((p) => p.key).sort()).toEqual([...BUSINESS_TYPES].sort());
  });

  for (const pack of PACKS) {
    it(`${pack.key}: every template parses and every limit names a basis and an https source`, () => {
      const keys = pack.templates.map((t) => t.key);
      expect(new Set(keys).size, 'no template key twice').toBe(keys.length);
      for (const t of pack.templates) {
        const where = `${pack.key}/${t.key}`;
        const def = templateDefinition.parse(t.definition);
        schedule.parse(t.schedule);
        expect(def.legalBasis.length, where).toBeGreaterThan(3);
        expect(def.sourceUrl, where).toMatch(https);
        if (t.scope === 'organization') expect(t.equipmentKinds ?? [], where).toEqual([]);
        for (const f of def.fields) {
          if (f.type === 'temperature' && f.limit) {
            if (f.limit.profile) expect(profiles.has(f.limit.profile), `${where}.${f.key} profile`).toBe(true);
            if (f.limit.min !== undefined || f.limit.max !== undefined) {
              expect(f.limit.basis, `${where}.${f.key}`).toBeTruthy();
              expect(f.limit.sourceUrl, `${where}.${f.key}`).toMatch(https);
            }
          }
          if (f.type === 'number' && (f.min !== undefined || f.max !== undefined)) expect(f.sourceUrl, `${where}.${f.key}`).toMatch(https);
        }
        for (const r of def.rules) expect(r.sourceUrl, `${where} rule`).toMatch(https);
      }
      for (const e of pack.equipmentSuggestions) if (e.limitProfileKey) expect(profiles.has(e.limitProfileKey), e.name).toBe(true);
      for (const s of pack.conceptStarter) {
        conceptStep.parse(s);
        if (s.templateKey) expect(keys, `${pack.key} concept → ${s.templateKey}`).toContain(s.templateKey);
      }
      expect(pack.furtherReading.length).toBeGreaterThan(0);
      for (const l of pack.furtherReading) expect(l.url).toMatch(https);
    });
  }

  it('leaves amount and keeping time of retained samples open and cites the BfR leaflet', () => {
    const t = PACKS.find((p) => p.key === 'catering')!.templates.find((x) => x.key === 'retained_sample')!;
    expect(t.definition.sourceUrl).toMatch(/^https:\/\/www\.bfr\.bund\.de\//);
    for (const k of ['amount', 'keep_days']) {
      const f = t.definition.fields.find((x) => x.key === k)!;
      expect(f.type).toBe('number');
      expect(f.type === 'number' && (f.min ?? f.max)).toBeUndefined();
    }
  });

  it('links the EU register of hygiene guides in every pack', () => {
    for (const p of PACKS) expect(p.furtherReading.map((l) => l.url)).toContain('https://webgate.ec.europa.eu/dyna2/hygienelegislation/show/886/1');
  });
});

const ctx = await testApp();
afterAll(() => ctx.close());

describe('packs API', () => {
  let owner: ReturnType<typeof client>;
  let cookie: string;
  let org: string;
  beforeEach(async () => {
    await reset(ctx.db);
    const s = await setupOrganization(ctx.app);
    cookie = s.cookie;
    owner = client(ctx.app, { cookie });
    org = s.me.organization.id;
  });

  it('lists the seven packs and shows one with schedules, sources and further reading', async () => {
    const list = await owner.get('/packs');
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(7);
    expect(list.body.map((p: { key: string }) => p.key)).not.toContain('test');
    const bakery = await owner.get('/packs/bakery');
    expect(bakery.status).toBe(200);
    expect(bakery.body.templates.find((t: { key: string }) => t.key === 'cleaning_daily').name).toMatch(/Sahnebläser/);
    expect(bakery.body.templates.every((t: { sourceUrl: string; scheduleText: string }) => https.test(t.sourceUrl) && t.scheduleText)).toBe(true);
    expect(bakery.body.furtherReading[0].title).toMatch(/EU-Register/);
    expect((await owner.get('/packs/test')).status).toBe(404);
    expect((await owner.get('/packs/nope')).status).toBe(404);
  });

  it('installs additively: a second pack adds only missing templates and keeps own changes', async () => {
    const first = await owner.post('/packs/restaurant/install', { businessType: 'restaurant', equipment: [{ name: 'Kühlschrank Küche', kind: 'fridge', limitProfileKey: 'chilled' }, { name: 'Fritteuse', kind: 'fryer' }] });
    expect(first.status).toBe(200);
    expect(first.body.templates.added).toContain('chill');
    expect(first.body.equipment).toBe(2);
    expect(first.body.conceptDraft).toBe(true);
    // The café renames its chill check (the plan editor does this through a new version; the name is enough here).
    await ctx.db.updateTable('check_template').set({ name: 'Kühlung Café' }).where('organization_id', '=', org).where('key', '=', 'chill').execute();

    const second = await owner.post('/packs/imbiss/install', { equipment: [{ name: 'Fritteuse', kind: 'fryer' }] });
    expect(second.status).toBe(200);
    expect(second.body.templates.added.sort()).toEqual(['mince_chill']);
    expect(second.body.templates.kept).toContain('chill');
    expect(second.body.equipment).toBe(0);
    expect(second.body.conceptDraft).toBe(false);
    const chill = await ctx.db.selectFrom('check_template').select(['name', 'current_version']).where('organization_id', '=', org).where('key', '=', 'chill').executeTakeFirstOrThrow();
    expect(chill).toEqual({ name: 'Kühlung Café', current_version: 1 });

    const again = await owner.post('/packs/imbiss/install', {});
    expect(again.body.templates.added).toEqual([]);
    expect((await ctx.db.selectFrom('pack_install').select('id').where('organization_id', '=', org).execute()).length).toBe(3);
    const audits = await ctx.db.selectFrom('audit_event').select('action').where('organization_id', '=', org).where('action', '=', 'pack.installed').execute();
    expect(audits).toHaveLength(3);
    expect((await ctx.db.selectFrom('haccp_settings').select('business_type').where('organization_id', '=', org).executeTakeFirstOrThrow()).business_type).toBe('restaurant');
  });

  it('installs only for those who may write the plan', async () => {
    const staff = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Mitarbeiter:in', 'koch@example.org') });
    expect((await staff.get('/packs')).status).toBe(200);
    expect((await staff.post('/packs/imbiss/install', {})).status).toBe(403);
    expect((await owner.post('/packs/imbiss/install', { equipment: [{ name: '', kind: 'fridge' }] })).status).toBe(400);
  });

});
