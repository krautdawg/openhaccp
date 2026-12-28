import { promisify } from 'node:util';
import { inflate } from 'node:zlib';

const unpack = promisify(inflate);
const PASSES = [[0, 0, 8, 8], [4, 0, 8, 8], [0, 4, 4, 8], [2, 0, 4, 4], [0, 2, 2, 4], [1, 0, 2, 2], [0, 1, 1, 2]] as const;

/** Larger than any signature or screenshot; phones save photos as JPEG, which go into a PDF without unpacking. */
export const MAX_PNG_PIXELS = 25_000_000;

/**
 * The pixels the PDF library unpacks for a PNG (0 for an opaque picture, which it embeds as it is), or null when the
 * picture is damaged or too large. The library unpacks without a limit and outside any try/catch, so whatever it would
 * stumble over has to be found here first.
 */
export async function pngPixels(b: Buffer): Promise<number | null> {
  if (b.length < 33 || b.toString('latin1', 12, 16) !== 'IHDR' || b.readUInt32BE(8) !== 13) return null;
  const [width, height, bits, interlaced] = [b.readUInt32BE(16), b.readUInt32BE(20), b[24]!, b[28] === 1];
  const channels = ({ 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 } as Record<number, number>)[b[25]!];
  if (!channels || ![1, 2, 4, 8, 16].includes(bits) || width * height === 0 || width * height > MAX_PNG_PIXELS) return null;
  const data: Buffer[] = [];
  let transparent = b[25]! > 3;
  let p = 33;
  for (let type = ''; type !== 'IEND'; ) {
    if (p + 12 > b.length) return null;
    const end = p + 8 + b.readUInt32BE(p);
    type = b.toString('latin1', p + 4, p + 8);
    // A second header, frames of an animation with sizes of their own, or a transparency chunk where none belongs: the
    // library does not skip that one, it reads its content as chunks.
    if (end + 4 > b.length || (type === 'tRNS' && b[25]! > 3) || ['IHDR', 'acTL', 'fcTL', 'fdAT'].includes(type)) return null;
    // The library fails on a long text chunk.
    if (type === 'tEXt' && end - p > 65_536) return null;
    if (type === 'tRNS' && b[25] === 3) transparent = true;
    if (type === 'IDAT') data.push(b.subarray(p + 8, end));
    p = end + 4;
  }
  const rows = (interlaced ? PASSES : [[0, 0, 1, 1]] as const).map(([x, y, dx, dy]) => ({ count: Math.ceil((height - y) / dy), bytes: Math.ceil((Math.max(0, Math.ceil((width - x) / dx)) * channels * bits) / 8) }));
  const raw = await unpack(Buffer.concat(data), { maxOutputLength: rows.reduce((n, r) => n + r.count * (r.bytes + 1), 64) }).catch(() => null);
  if (!raw) return null;
  // Every row starts with its filter, 0 to 4; the library stops the process at any other. Counted as the library does,
  // with rows even in an empty pass: an interlaced picture under five pixels may be refused, never let through.
  let at = 0;
  for (const r of rows) for (let i = 0; i < r.count && at < raw.length; i++, at += r.bytes + 1) if (raw[at]! > 4) return null;
  return interlaced || transparent ? width * height : 0;
}
