import { crc32, deflateSync } from 'node:zlib';
import { sql } from 'kysely';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signedMandatePdf } from '../src/server/applications/pdf.ts';
import { MIN_INK_PIXELS, parseSignature } from '../src/server/applications/signature.ts';
import { putBlob } from '../src/server/files/store.ts';
import { anonymise } from '../src/server/gdpr/service.ts';
import { setMailer } from '../src/server/mail/transport.ts';
import { pruneApplications } from '../src/server/routes/applications.ts';
import { client, reset, setupClub, testApp, userWithRole } from './helpers.ts';

// Records what the signed mandate PDF is printed from; the PDF itself is still made.
vi.mock('../src/server/applications/pdf.ts', async (orig) => {
  const real = await orig<typeof import('../src/server/applications/pdf.ts')>();
  return { ...real, signedMandatePdf: vi.fn(real.signedMandatePdf) };
});

const ctx = await testApp();
afterAll(() => ctx.close());

const MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const chunk = (type: string, data: Buffer, crc?: number) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(4 + body.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc ?? crc32(body), 4 + body.length);
  return out;
};
const ihdrOf = (w: number, h: number, tail: [number, number, number] = [0, 0, 0]) => {
  const b = Buffer.alloc(13);
  b.writeUInt32BE(w, 0);
  b.writeUInt32BE(h, 4);
  b[8] = 8;
  b[9] = 6;
  [b[10], b[11], b[12]] = tail;
  return b;
};
const idatOf = (w: number, h: number, rgba: [number, number, number, number]) => {
  const raw = Buffer.alloc(h * (1 + w * 4));
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) Buffer.from(rgba).copy(raw, y * (1 + w * 4) + 1 + x * 4);
  return deflateSync(raw);
};
/** An 8-bit RGBA PNG, as a canvas exports it. */
const png = (w: number, h: number, rgba: [number, number, number, number]) => Buffer.concat([MAGIC, chunk('IHDR', ihdrOf(w, h)), chunk('IDAT', idatOf(w, h, rgba)), chunk('IEND', Buffer.alloc(0))]);
const dataUrl = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`;
/** An RGBA PNG from a pixel function, every scanline written with the given PNG filter (0 none, 1 sub, 2 up, 3 average, 4 paeth). */
const drawn = (w: number, h: number, at: (x: number, y: number) => number[], filter = 0) => {
  const stride = 1 + w * 4;
  const pix = (x: number, y: number, c: number) => (x < 0 || y < 0 ? 0 : at(x, y)[c]!);
  const raw = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    raw[y * stride] = filter;
    for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      const [a, b, d] = [pix(x - 1, y, c), pix(x, y - 1, c), pix(x - 1, y - 1, c)];
      const p = a + b - d;
      const paeth = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - d) ? a : Math.abs(p - b) <= Math.abs(p - d) ? b : d;
      const pred = [0, a, b, (a + b) >> 1, paeth][filter]!;
      raw[y * stride + 1 + x * 4 + c] = (pix(x, y, c) - pred) & 0xff;
    }
  }
  return Buffer.concat([MAGIC, chunk('IHDR', ihdrOf(w, h)), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
};
const CLEAR = [0, 0, 0, 0];
const PEN = [20, 32, 46, 255];
/** A pen stroke: two dark lines across a transparent field, as the signature pad draws it. */
const stroke = (filter = 0) => drawn(60, 20, (x, y) => (y === 9 || y === 10 ? PEN : CLEAR), filter);
const INK = dataUrl(stroke());

let admin: ReturnType<typeof client>;
let cookie: string;
beforeEach(async () => {
  await reset(ctx.db);
  setMailer(null);
  cookie = (await setupClub(ctx.app)).cookie;
  admin = client(ctx.app, { cookie });
  await admin.patch('/organization', { creditorId: 'DE98ZZZ09999999999', mandateSignature: 'required' });
  expect((await admin.post('/application-forms', { slug: 'mitmachen', title: 'Mitglied werden', consentText: 'Ich erkenne die Satzung an.' })).status).toBe(201);
});

const person = { firstName: 'Sina', lastName: 'Signum', birthDate: '1990-05-02', email: 'sina@example.org', street: 'Am Bad 3', postalCode: '12345', city: 'Musterstadt', mandate: { accountHolder: 'Sina Signum', iban: 'DE02 1203 0000 0000 2020 51' } };

// Every submission gets its own address: the endpoint allows 10 per 10 minutes and IP, counted across the whole file.
let ip = 0;
/** One form token for several tries: refused submissions store nothing, so the token stays unused. */
async function tryer() {
  const form = (await ctx.app.inject({ method: 'GET', url: '/api/v1/public/forms/mitmachen' })).json();
  await new Promise((r) => setTimeout(r, 3100));
  // Like the form: with a signature it says under which creditor data the mandate text was shown.
  const shown = { club: form.clubName, creditorId: form.creditorId };
  return (signature?: string, withShown = true) => ctx.app.inject({ method: 'POST', url: '/api/v1/public/forms/mitmachen/submit', remoteAddress: `203.0.113.${++ip}`, payload: { token: form.token, consent: true, data: person, signature, mandateShown: signature && withShown ? shown : undefined } });
}

/** Submits a signed application and accepts it; returns the member and the signed mandate's file. */
async function signedMember() {
  const r = await (await tryer())(INK);
  expect(r.statusCode, r.body).toBe(201);
  const [app] = (await admin.get('/applications')).body;
  const acc = await admin.post(`/applications/${app.id}/accept`, {});
  expect(acc.status, JSON.stringify(acc.body)).toBe(200);
  const mandate = await ctx.db.selectFrom('sepa_mandate').selectAll().executeTakeFirstOrThrow();
  return { app, memberId: acc.body.memberId as string, mandateStatus: acc.body.mandateStatus, mandate, fileId: mandate.signature_file_id! };
}

describe('mandate signature', () => {
  it('refuses unusable images at the trust boundary', () => {
    const invalid = { error: 'Die Unterschrift ist kein gültiges PNG-Bild.' };
    const IEND = chunk('IEND', Buffer.alloc(0));
    const ok = { ihdr: chunk('IHDR', ihdrOf(10, 10)), idat: chunk('IDAT', idatOf(10, 10, [20, 32, 46, 255])) };
    const check = (...parts: Buffer[]) => parseSignature(dataUrl(Buffer.concat([MAGIC, ...parts])));
    expect(parseSignature('data:image/jpeg;base64,AAAA')).toEqual({ error: 'Die Unterschrift muss ein PNG-Bild sein.' });
    expect(parseSignature(dataUrl(Buffer.from('GIF89a not a png at all')))).toEqual(invalid);
    expect(parseSignature(dataUrl(Buffer.alloc(200_001)))).toEqual({ error: 'Die Unterschrift ist zu groß.' });
    expect(parseSignature(dataUrl(png(40, 20, [0, 0, 0, 0])))).toEqual({ error: 'Die Unterschrift ist leer.' });
    expect(parseSignature(dataUrl(png(3000, 1, [0, 0, 0, 255])))).toEqual(invalid);
    // A second IHDR (a reader that takes the first sees a huge image).
    expect(check(ok.ihdr, chunk('IHDR', ihdrOf(10, 10)), ok.idat, IEND)).toEqual(invalid);
    expect(check(chunk('IHDR', ihdrOf(30000, 30000)), ok.ihdr, ok.idat, IEND)).toEqual(invalid);
    // Compression, filter and interlace method other than 0.
    for (const tail of [[1, 0, 0], [0, 1, 0], [0, 0, 1]] as const) expect(check(chunk('IHDR', ihdrOf(1, 1, [...tail])), ok.idat, IEND)).toEqual(invalid);
    // A broken checksum.
    expect(check(ok.ihdr, chunk('IDAT', idatOf(10, 10, [20, 32, 46, 255]), 1234), IEND)).toEqual(invalid);
    // Order: IHDR first, IDAT back to back, IEND last.
    expect(check(ok.idat, ok.ihdr, IEND)).toEqual(invalid);
    const [a, b] = [idatOf(10, 10, [20, 32, 46, 255]).subarray(0, 4), idatOf(10, 10, [20, 32, 46, 255]).subarray(4)];
    expect(check(ok.ihdr, chunk('IDAT', a), chunk('tEXt', Buffer.from('x')), chunk('IDAT', b), IEND)).toEqual(invalid);
    expect(check(ok.ihdr, ok.idat)).toEqual(invalid);
    // Bytes after IEND (a polyglot) and an unknown critical chunk.
    expect(check(ok.ihdr, ok.idat, IEND, Buffer.from('<script>'))).toEqual(invalid);
    expect(check(ok.ihdr, ok.idat, IEND, chunk('tEXt', Buffer.from('x')))).toEqual(invalid);
    expect(check(ok.ihdr, chunk('XXXX', Buffer.from('x')), ok.idat, IEND)).toEqual(invalid);
    // Ancillary chunks pass but are not kept: what is stored is a canonical re-encoding.
    const withText = check(ok.ihdr, chunk('tEXt', Buffer.from('Comment\0hallo')), ok.idat, IEND);
    expect(withText).toHaveProperty('png');
    expect((withText as { png: Buffer }).png.includes(Buffer.from('tEXt'))).toBe(false);
    expect(parseSignature(INK)).toHaveProperty('png');
  });

  it('counts only ink a reader sees on white paper', () => {
    const blank = { error: 'Die Unterschrift ist leer.' };
    // Fully transparent but with colour bytes (old check: any non-zero byte), and opaque white.
    expect(parseSignature(dataUrl(png(40, 20, [255, 0, 0, 0])))).toEqual(blank);
    expect(parseSignature(dataUrl(png(40, 20, [255, 255, 255, 255])))).toEqual(blank);
    // Faint: dark pen at 10 % opacity, and light grey; both vanish in print.
    expect(parseSignature(dataUrl(png(40, 20, [20, 32, 46, 25])))).toEqual(blank);
    expect(parseSignature(dataUrl(png(40, 20, [220, 220, 220, 255])))).toEqual(blank);
    // A single dot is not a signature.
    const dot = parseSignature(dataUrl(drawn(40, 20, (x, y) => (x < 3 && y < 3 ? PEN : CLEAR))));
    expect(dot).toEqual({ error: 'Die Unterschrift ist kaum zu sehen. Bitte unterschreib noch einmal deutlich.' });
    expect(MIN_INK_PIXELS).toBeGreaterThan(9);
    // A real stroke passes however its scanlines are filtered, and the canonical copy decodes to the same pixels.
    for (const filter of [0, 1, 2, 3, 4]) expect(parseSignature(dataUrl(stroke(filter))), `filter ${filter}`).toHaveProperty('png');
    // White ink under the sub filter: raw bytes are non-zero, the pixels are not ink.
    expect(parseSignature(dataUrl(drawn(40, 20, () => [255, 255, 255, 255], 1)))).toEqual(blank);
  });

  it('refuses a missing or invalid signature when the club requires one', async () => {
    expect((await (await ctx.app.inject({ method: 'GET', url: '/api/v1/public/forms/mitmachen' })).json()).signature).toBe('required');
    const submit = await tryer();
    const missing = await submit();
    expect(missing.statusCode, missing.body).toBe(400);
    expect(missing.json().errors[0].field).toBe('signature');
    const broken = await submit(dataUrl(Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])));
    expect(broken.statusCode).toBe(400);
    expect(broken.json().errors[0]).toEqual({ field: 'signature', message: 'Die Unterschrift ist kein gültiges PNG-Bild.' });
    expect(await ctx.db.selectFrom('application').select('id').execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('file').select('id').execute()).toHaveLength(0);
  });

  it('keeps the paper way when the setting is optional or off', async () => {
    await admin.patch('/organization', { mandateSignature: 'optional' });
    const submit = await tryer();
    expect((await submit()).statusCode).toBe(201);
    await admin.patch('/organization', { mandateSignature: 'off' });
    expect((await (await ctx.app.inject({ method: 'GET', url: '/api/v1/public/forms/mitmachen' })).json()).signature).toBe('off');
    const unwanted = await (await tryer())(INK);
    expect(unwanted.statusCode).toBe(400);
    expect(unwanted.json().errors[0]).toEqual({ field: 'signature', message: 'Dieses Formular nimmt keine Unterschrift an.' });
    const [app] = (await admin.get('/applications')).body;
    expect(app.signedAt).toBeNull();
    expect((await admin.post(`/applications/${app.id}/accept`, {})).body.mandateStatus).toBe('pending_evidence');
    expect(await ctx.db.selectFrom('file').select('id').execute()).toHaveLength(0);
  });

  it('stores the signature with time and IP and turns it into an immutable signed mandate on acceptance', async () => {
    const { app, memberId, mandateStatus, mandate, fileId } = await signedMember();
    const stored = await ctx.db.selectFrom('application').selectAll().executeTakeFirstOrThrow();
    expect(stored.signature_ip).toMatch(/^203\.0\.113\.\d+$/);
    expect(app.signedAt).toBe(stored.signed_at!.toISOString());
    expect(mandateStatus).toBe('active');
    const files = (await admin.get(`/files?memberId=${memberId}`)).body as { id: string; name: string; mimeType: string }[];
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ id: fileId, mimeType: 'application/pdf', name: `SEPA-Mandat ${mandate.reference} (online unterschrieben).pdf` });
    const pdf = await ctx.app.inject({ method: 'GET', url: `/api/v1/files/${fileId}/content`, headers: { cookie } });
    expect(pdf.rawPayload.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.rawPayload.length).toBeGreaterThan(2000);
    const event = await ctx.db.selectFrom('audit_event').select(['action', 'entity_id']).where('action', '=', 'mandate.signed_online').executeTakeFirstOrThrow();
    expect(event.entity_id).toBe(memberId);

    // Evidence stays as it was made: no new version, no rename, no deletion, no other file behind the mandate.
    const version = await ctx.app.inject({ method: 'POST', url: `/api/v1/files/${fileId}/versions`, headers: { cookie, 'content-type': 'application/octet-stream', 'idempotency-key': crypto.randomUUID() }, payload: Buffer.from('%PDF-1.4 anders') });
    expect(version.statusCode, version.body).toBe(409);
    expect((await admin.patch(`/files/${fileId}`, { name: 'anders.pdf' })).status).toBe(409);
    expect((await admin.del(`/files/${fileId}`)).status).toBe(409);
    await expect(ctx.db.updateTable('sepa_mandate').set({ signature_file_id: stored.signature_file_id }).where('id', '=', mandate.id).execute()).rejects.toThrow(/immutable/);
  });

  it('prints the mandate under the creditor data the applicant signed, not today\'s settings', async () => {
    const submit = await tryer();
    // Missing, or the club changed its creditor ID while the form was open: no signature under other words.
    const missing = await submit(INK, false);
    expect(missing.statusCode).toBe(400);
    expect(missing.json().errors[0].field).toBe('mandateShown');
    expect((await admin.patch('/organization', { creditorId: 'DE09ZZZ00000000001' })).status).toBe(200);
    const stale = await submit(INK);
    expect(stale.statusCode, stale.body).toBe(409);
    expect(stale.json().type).toMatch(/mandate-changed/);
    await admin.patch('/organization', { creditorId: 'DE98ZZZ09999999999' });
    vi.mocked(signedMandatePdf).mockClear();
    const ok = await submit(INK);
    expect(ok.statusCode, ok.body).toBe(201);
    const stored = await ctx.db.selectFrom('application').select('mandate_snapshot').where('signed_at', 'is not', null).executeTakeFirstOrThrow();
    expect(stored.mandate_snapshot).toMatchObject({ creditorId: 'DE98ZZZ09999999999' });
    expect((stored.mandate_snapshot as { text: string }).text).toContain('Gläubiger-ID DE98ZZZ09999999999');
    await expect(ctx.db.updateTable('application').set({ mandate_snapshot: JSON.stringify({ club: 'x', creditorId: null, text: 'x' }) }).execute()).rejects.toThrow(/immutable/);
    // The club changes its creditor ID before accepting: the signed mandate keeps the one that was signed.
    expect((await admin.patch('/organization', { creditorId: 'DE09ZZZ00000000001' })).status).toBe(200);
    const app = ((await admin.get('/applications')).body as { id: string; signedAt: string | null }[]).find((x) => x.signedAt)!;
    const acc = await admin.post(`/applications/${app.id}/accept`, { ignoreDuplicates: true });
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    expect(acc.body.mandateStatus).toBe('active');
    expect(vi.mocked(signedMandatePdf)).toHaveBeenCalledTimes(1);
    const printed = vi.mocked(signedMandatePdf).mock.calls[0]![0];
    expect(printed.creditorId).toBe('DE98ZZZ09999999999');
    expect(printed.text).toBe((stored.mandate_snapshot as { text: string }).text);
    expect(printed.text).not.toContain('DE09ZZZ00000000001');
  });

  it('shows the signed mandate (full IBAN) only to those who may see IBANs', async () => {
    const { memberId, fileId } = await signedMember();
    const trainer = client(ctx.app, { cookie: await userWithRole(ctx.app, cookie, 'Trainer:in') });
    const listed = await trainer.get(`/files?memberId=${memberId}`);
    expect(listed.status).toBe(200);
    expect(listed.body).toEqual([]);
    expect((await trainer.get(`/files/${fileId}/content`)).status).toBe(404);
    expect((await trainer.get(`/files/${fileId}/versions`)).status).toBe(404);
    expect((await admin.get(`/files?memberId=${memberId}`)).body.map((f: { id: string }) => f.id)).toEqual([fileId]);
    expect((await admin.get(`/files/${fileId}/content`)).status).toBe(200);
  });

  it('accepts the application even when the stored signature cannot be embedded', async () => {
    const r = await (await tryer())(INK);
    expect(r.statusCode).toBe(201);
    const stored = await ctx.db.selectFrom('application').select('signature_file_id').executeTakeFirstOrThrow();
    await ctx.db.updateTable('file').set({ sha256: await putBlob(Buffer.from('kein Bild')) }).where('id', '=', stored.signature_file_id!).execute();
    const [app] = (await admin.get('/applications')).body;
    const acc = await admin.post(`/applications/${app.id}/accept`, {});
    expect(acc.status, JSON.stringify(acc.body)).toBe(200);
    expect(acc.body.mandateStatus).toBe('pending_evidence');
    expect((await ctx.db.selectFrom('sepa_mandate').select('signature_file_id').executeTakeFirstOrThrow()).signature_file_id).toBeNull();
    expect(await ctx.db.selectFrom('audit_event').select('id').where('action', '=', 'mandate.signature_unusable').execute()).toHaveLength(1);
  });

  it('erasure scrubs time, IP and the signature files', async () => {
    const { memberId } = await signedMember();
    const m = await ctx.db.selectFrom('member').select(['person_id', 'organization_id']).where('id', '=', memberId).executeTakeFirstOrThrow();
    await ctx.db.transaction().execute((tx) => anonymise(tx, m.organization_id, m.person_id));
    const a = await ctx.db.selectFrom('application').select(['signed_at', 'signature_ip', 'signature_file_id']).executeTakeFirstOrThrow();
    expect(a).toEqual({ signed_at: null, signature_ip: null, signature_file_id: null });
    // The signed wording stays: it is club data (name, creditor ID, mandate text), nothing about the person.
    const kept = await ctx.db.selectFrom('application').select('mandate_snapshot').executeTakeFirstOrThrow();
    expect(JSON.stringify(kept.mandate_snapshot)).not.toMatch(/Sina|Signum|DE02/);
    expect(await ctx.db.selectFrom('file').select('id').where('purpose', 'in', ['signature', 'document']).execute()).toHaveLength(0);
  });

  it('pruning old spam deletes its signature file', async () => {
    const r = await (await tryer())(INK);
    expect(r.statusCode).toBe(201);
    const [app] = (await admin.get('/applications')).body;
    expect((await admin.post('/applications/decide', { ids: [app.id], action: 'spam' })).status).toBe(200);
    // created_at is frozen by the payload trigger; age the row around it.
    await sql`alter table application disable trigger application_payload_immutable`.execute(ctx.db);
    await ctx.db.updateTable('application').set({ created_at: new Date(Date.now() - 31 * 86_400_000) }).execute();
    await sql`alter table application enable trigger application_payload_immutable`.execute(ctx.db);
    await pruneApplications(ctx.db);
    expect(await ctx.db.selectFrom('application').select('id').execute()).toHaveLength(0);
    expect(await ctx.db.selectFrom('file').select('id').execute()).toHaveLength(0);
  });
});
