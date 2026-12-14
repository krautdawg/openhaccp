import { crc32, deflateSync, inflateSync } from 'node:zlib';

export const MAX_SIGNATURE_BYTES = 200_000;
const MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAX_W = 2000;
const MAX_H = 1000;
/** A pixel counts as ink when, laid on white, it is darker than mid-grey. */
const INK_LUMINANCE = 128;
/** About a short stroke of the 2.2 px pen; a dot or a speck stays below. */
export const MIN_INK_PIXELS = 50;

function chunk(type: string, data: Buffer) {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const out = Buffer.alloc(4 + body.length + 4);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), 4 + body.length);
  return out;
}

/**
 * Checks a drawn signature at the trust boundary: a PNG data URL of at most 200 KB that the signature pad could have
 * made (8-bit RGBA, not interlaced, sane size, valid chunk order and checksums, nothing after IEND) and that shows
 * a visible signature (enough dark pixels on white). Returns a canonical re-encoding (IHDR, IDAT, IEND only), so no other reader ever sees the sender's bytes,
 * or a German reason.
 */
export function parseSignature(dataUrl: string): { png: Buffer } | { error: string } {
  const m = /^data:image\/png;base64,([A-Za-z0-9+/]+={0,2})$/.exec(dataUrl);
  if (!m) return { error: 'Die Unterschrift muss ein PNG-Bild sein.' };
  const png = Buffer.from(m[1]!, 'base64');
  if (png.length > MAX_SIGNATURE_BYTES) return { error: 'Die Unterschrift ist zu groß.' };
  const invalid = { error: 'Die Unterschrift ist kein gültiges PNG-Bild.' };
  if (png.length < 8 || !png.subarray(0, 8).equals(MAGIC)) return invalid;
  let ihdr: Buffer | undefined;
  const idat: Buffer[] = [];
  let idatDone = false;
  let off = 8;
  for (let ended = false; !ended; ) {
    if (off + 12 > png.length) return invalid;
    const len = png.readUInt32BE(off);
    if (off + 12 + len > png.length) return invalid;
    const type = png.toString('latin1', off + 4, off + 8);
    if (crc32(png.subarray(off + 4, off + 8 + len)) !== png.readUInt32BE(off + 8 + len)) return invalid;
    const data = png.subarray(off + 8, off + 8 + len);
    // IHDR exactly once and first; IDAT chunks back to back; IEND last.
    if ((off === 8) !== (type === 'IHDR')) return invalid;
    if (type === 'IHDR') ihdr = data;
    else if (type === 'IDAT') {
      if (idatDone) return invalid;
      idat.push(data);
    } else {
      if (idat.length) idatDone = true;
      if (type === 'IEND') { if (len !== 0) return invalid; ended = true; }
      // An unknown critical chunk (upper-case first letter) changes how the image reads; ancillary ones are dropped.
      else if (type.charCodeAt(0) < 0x61) return invalid;
    }
    off += 12 + len;
  }
  if (off !== png.length || !ihdr || ihdr.length !== 13 || !idat.length) return invalid;
  const w = ihdr.readUInt32BE(0);
  const h = ihdr.readUInt32BE(4);
  // 8 bit, RGBA, deflate, standard filters, not interlaced: what a canvas exports.
  if (!w || !h || w > MAX_W || h > MAX_H || ihdr[8] !== 8 || ihdr[9] !== 6 || ihdr[10] !== 0 || ihdr[11] !== 0 || ihdr[12] !== 0) return invalid;
  const stride = 1 + w * 4;
  let raw: Buffer;
  try {
    // The cap stops a small file from inflating into gigabytes.
    raw = inflateSync(Buffer.concat(idat), { maxOutputLength: stride * h });
  } catch {
    return invalid;
  }
  if (raw.length !== stride * h) return invalid;
  // Undo the scanline filters, then count ink: pixels that show dark on white paper, as the PDF prints them. A
  // transparent, white or faint image, or a lone dot, is no signature.
  const px = Buffer.alloc(w * 4 * h);
  const row = w * 4;
  let ink = 0;
  for (let y = 0; y < h; y++) {
    const filter = raw[y * stride]!;
    if (filter > 4) return invalid;
    for (let i = 0; i < row; i++) {
      const x = raw[y * stride + 1 + i]!;
      const a = i >= 4 ? px[y * row + i - 4]! : 0;
      const b = y ? px[(y - 1) * row + i]! : 0;
      const c = i >= 4 && y ? px[(y - 1) * row + i - 4]! : 0;
      let pred = 0;
      if (filter === 1) pred = a;
      else if (filter === 2) pred = b;
      else if (filter === 3) pred = (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        pred = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * row + i] = (x + pred) & 0xff;
    }
    for (let i = y * row; i < (y + 1) * row; i += 4) {
      const alpha = px[i + 3]! / 255;
      const lum = 0.299 * px[i]! + 0.587 * px[i + 1]! + 0.114 * px[i + 2]!;
      if (alpha * lum + (1 - alpha) * 255 < INK_LUMINANCE) ink++;
    }
  }
  if (!ink) return { error: 'Die Unterschrift ist leer.' };
  if (ink < MIN_INK_PIXELS) return { error: 'Die Unterschrift ist kaum zu sehen. Bitte unterschreib noch einmal deutlich.' };
  return { png: Buffer.concat([MAGIC, chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]) };
}
