import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ALLERGEN, BUSINESS_TYPE, CLASSIFICATION, DUE_STATUS, HAZARD_KIND, OUTCOME, STAFF_RECORD_KIND, VIA, WEEKDAY } from '../src/shared/haccp/labels.ts';
import { loadExport } from '../src/server/haccp-export/data.ts';
import { problemText } from '../src/server/http/problem.ts';
import { msgIf } from '../src/server/lang/index.ts';
import { PROBLEM_TEXTS } from '../src/server/lang/catalog/problems.ts';
import { server } from '../src/server/lang/catalog/server.ts';
import { problemTexts } from '../src/server/lang/problemTexts.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { inspectionDoc } from '../src/server/pdf/inspection.ts';
import { reset, testApp } from './helpers.ts';
import { haccpOrg } from './haccp/fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

const holes = (s: string) => [...s.matchAll(/\{+(\w+)\}+/g)].map((m) => m[1]).sort();

describe('server catalogs (L5)', () => {
  it('has a German and an English text for every key, with the same placeholders', () => {
    const en = server.en as Record<string, string>;
    for (const [key, de] of Object.entries(server.de)) {
      expect(de, key).not.toBe('');
      expect(en[key], key).toBeTruthy();
      expect(holes(en[key]!), key).toEqual(holes(de));
    }
    for (const [de, en] of PROBLEM_TEXTS) {
      expect(en, de).toBeTruthy();
      expect(holes(en), de).toEqual(holes(de));
    }
  });

  it('translates every German problem text in the sources', () => {
    const listed = new Set(PROBLEM_TEXTS.map(([de]) => de));
    const missing = [...problemTexts(process.cwd())].filter(([de]) => {
      if (listed.has(de)) return false;
      // The extractor names placeholders after the code (`{f_label}`); the catalog uses short names.
      const sample = de.replace(/\{\w+\}/g, 'X');
      return problemText('en', sample) === sample;
    });
    expect(missing.map(([de, file]) => `${file}: ${de}`)).toEqual([]);
  });

  it('has an English label for every HACCP label the documents show', () => {
    const groups = { outcome: OUTCOME, dueStatus: DUE_STATUS, via: VIA, staffRecord: STAFF_RECORD_KIND, allergen: ALLERGEN, businessType: BUSINESS_TYPE, weekday: WEEKDAY, hazard: HAZARD_KIND, classification: CLASSIFICATION };
    for (const [group, map] of Object.entries(groups)) for (const key of Object.keys(map)) expect(msgIf('en', `label.${group}.${key}`), `${group}.${key}`).toBeTruthy();
  });

  it('fills placeholders and translates nouns inside a problem text', () => {
    expect(problemText('en', 'Gerät nicht gefunden.')).toBe('Unit not found.');
    expect(problemText('en', 'Wähle höchstens 31 Tage.')).toBe('Choose at most 31 days.');
    expect(problemText('de', 'Gerät nicht gefunden.')).toBe('Gerät nicht gefunden.');
    expect(problemText('en', 'Freitext eines Nutzers')).toBe('Freitext eines Nutzers');
  });
});

describe('English output (L5)', () => {
  let k: Awaited<ReturnType<typeof haccpOrg>>;
  const sent: { to: string; subject: string; text: string }[] = [];
  beforeEach(async () => {
    await reset(ctx.db);
    k = await haccpOrg(ctx);
    sent.length = 0;
    setMailer({ sendMail: async (m: { to: string; subject: string; text: string }) => (sent.push(m), {}) } as never);
  });
  afterEach(() => setMailer(null));

  it('answers a problem in English with Content-Language, keeping type and field keys', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/v1/record/entries/00000000-0000-4000-8000-000000000000/pdf', headers: { cookie: `${k.cookies.owner}; ui_lang=en` } });
    expect(r.statusCode).toBe(404);
    expect(r.headers['content-language']).toBe('en');
    expect(r.json()).toMatchObject({ type: expect.stringMatching(/not-found$/), title: 'Entry not found.' });
    const de = await ctx.app.inject({ method: 'GET', url: '/api/v1/record/entries/00000000-0000-4000-8000-000000000000/pdf', headers: { cookie: k.cookies.owner } });
    expect(de.json().title).toBe('Eintrag nicht gefunden.');
  });

  it('mails a password reset in the language of the request', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/api/v1/auth/password/forgot', headers: { cookie: 'ui_lang=en' }, payload: { email: 'erika@example.org' } });
    expect(r.statusCode).toBeLessThan(300);
    for (let i = 0; i < 40 && !sent.length; i++) await new Promise((res) => setTimeout(res, 50));
    expect(sent[0]?.subject).toMatch(/^New password for /);
    expect(sent[0]?.text).toContain('the link is valid for 60 minutes');
  });

  it('writes the inspector PDF in German by default and in English on request', async () => {
    const scope = { from: '2026-11-01', to: '2026-11-30', includeStaff: true, includeAllergens: true };
    const en = inspectionDoc(await loadExport(ctx.db, k.org, scope, 'en'), { number: '2026-0001', createdAt: new Date(), createdBy: 'Erika Mustermann', lang: 'en' });
    expect(en.title).toBe('Food safety self-checks');
    expect(en.lang).toBe('en');
    expect(en.sections[0]!.note).toContain('Regulation (EC) No 852/2004, Art. 5(4)');
    expect(en.sections.map((s) => s.heading)).toEqual(expect.arrayContaining(['Deviations', 'Incidents', 'Defects', 'Sensor alarms', 'Team records']));
    const de = inspectionDoc(await loadExport(ctx.db, k.org, scope), { number: '2026-0001', createdAt: new Date(), createdBy: 'Erika Mustermann' });
    expect(de.title).toBe('Eigenkontrollen');

    const pdf = await ctx.app.inject({ method: 'POST', url: '/api/v1/exports/inspection.pdf', headers: { cookie: `${k.cookies.owner}; ui_lang=en`, 'content-type': 'application/json' }, payload: { from: scope.from, to: scope.to } });
    expect(pdf.headers['content-disposition']).toContain('Eigenkontrollen-');
    const asked = await ctx.app.inject({ method: 'POST', url: '/api/v1/exports/inspection.pdf', headers: { cookie: k.cookies.owner, 'content-type': 'application/json' }, payload: { from: scope.from, to: scope.to, language: 'en' } });
    expect(asked.statusCode).toBe(200);
    expect(asked.headers['content-disposition']).toContain('Self-checks-');
  });

  it('heads the CSV in the requester’s language and keeps the cells', async () => {
    const q = '/api/v1/exports/checks.csv?from=2026-11-01&to=2026-11-30';
    const en = await ctx.app.inject({ url: q, headers: { cookie: `${k.cookies.owner}; ui_lang=en` } });
    expect(en.body.split('\r\n')[0]).toBe('\uFEFFNo.;Measured at;Saved at;Late;Template;Version;Unit;Values;Limits;Result;Immediate action;Corrects no.;Reason for correction;Replaced by correction;Person;Site;Area;Note;Capture;Device clock offset (min);Temperature (°C);Hash');
    const de = await ctx.app.inject({ url: `${q}&language=de`, headers: { cookie: `${k.cookies.owner}; ui_lang=en` } });
    expect(de.body.split('\r\n')[0]).toMatch(/^\uFEFFNr\.;Messzeit;/);
  });
});
