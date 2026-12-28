import { crc32, deflateSync } from 'node:zlib';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { putBlob } from '../../src/server/files/store.ts';
import { pngPixels } from '../../src/server/files/png.ts';
import { entryContent, loadEntryDoc } from '../../src/server/pdf/entry.ts';
import { reset, testApp } from '../helpers.ts';
import { haccpOrg } from './fixtures.ts';

const ctx = await testApp();
afterAll(() => ctx.close());

let k: Awaited<ReturnType<typeof haccpOrg>>;
beforeEach(async () => {
  await reset(ctx.db);
  k = await haccpOrg(ctx);
});

const chunk = (type: string, data: Buffer, length = data.length) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(length);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
/** RGBA, 8 bits: what a signature pad saves. */
function png(width: number, height: number, data: Buffer, extra: Buffer[] = [], interlaced = 0) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, interlaced], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), ...extra, chunk('IDAT', data), chunk('IEND', Buffer.alloc(0))]);
}
const sound = png(20, 10, deflateSync(Buffer.alloc(10 * 81)));
const bad: [string, Buffer][] = [
  ['huge dimensions', png(12_000, 12_000, deflateSync(Buffer.alloc(100)))],
  ['more data than its size', png(1, 1, deflateSync(Buffer.alloc(100_000)))],
  ['damaged data', png(1, 1, Buffer.from('nonsense'))],
  ['an unknown row filter', png(1, 1, deflateSync(Buffer.from([9, 0, 0, 0, 0])))],
  ['a chunk longer than the file', png(1, 1, deflateSync(Buffer.alloc(5)), [chunk('teSt', Buffer.alloc(0), 0xfffffff4)])],
  ['transparency where none belongs', png(1, 1, deflateSync(Buffer.alloc(5)), [chunk('tRNS', Buffer.alloc(2))])],
  ['a text the PDF library cannot read', png(1, 1, deflateSync(Buffer.alloc(5)), [chunk('tEXt', Buffer.alloc(1_000_000, 65))])],
  ['a second header', png(1, 1, deflateSync(Buffer.alloc(5)), [chunk('IHDR', Buffer.alloc(13))])],
];

const upload = async (bytes: Buffer) => (await ctx.app.inject({ method: 'POST', url: '/api/v1/checks/files?purpose=photo', headers: { cookie: k.cookies.staff, 'content-type': 'application/octet-stream', 'x-file-type': 'image/png', 'idempotency-key': crypto.randomUUID() }, payload: bytes }));

describe('PNG pictures', () => {
  it('knows a sound picture, interlaced or not', async () => {
    expect(await pngPixels(sound)).toBe(200);
    expect(await pngPixels(png(2, 2, deflateSync(Buffer.alloc(5 + 5 + 9)), [], 1))).toBe(4);
    // Opaque: embedded without unpacking, so it takes nothing of a sheet's room.
    const opaque = png(20, 10, deflateSync(Buffer.alloc(10 * 61)));
    opaque[25] = 2;
    expect(await pngPixels(opaque)).toBe(0);
  });

  it.each(bad)('refuses %s at the upload', async (_name, bytes) => {
    const res = await upload(bytes);
    expect(res.statusCode).toBe(413);
    expect(res.json().type).toMatch(/image-too-large$/);
  });

  it('leaves a picture stored earlier out of the entry PDF', async () => {
    const up = await upload(sound);
    expect(up.statusCode, up.body).toBe(201);
    const id = up.json().id as string;
    const entry = await k.as('staff').post('/checks/entries', { templateId: k.templates.chill, equipmentId: k.equipment.fridge, performedAt: new Date().toISOString(), values: { temp: 9 }, correctiveAction: { text: 'Umgelagert', photoFileId: id } });
    expect(entry.status, JSON.stringify(entry.body)).toBe(201);
    const thumbs = async () => entryContent((await loadEntryDoc(ctx.db, k.org, entry.body.id, false))!).thumbs.length;
    expect(await thumbs()).toBe(1);
    await ctx.db.updateTable('file').set({ sha256: await putBlob(bad[3]![1]) }).where('id', '=', id).execute();
    expect(await thumbs()).toBe(0);
    const pdf = await ctx.app.inject({ url: `/api/v1/record/entries/${entry.body.id}/pdf`, headers: { cookie: k.cookies.owner } });
    expect(pdf.statusCode).toBe(200);
  });
});
