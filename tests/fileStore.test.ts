import { mkdir, mkdtemp, readFile, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { config } from '../src/server/config.ts';
import { getBlob, putBlob, sha256Of } from '../src/server/files/store.ts';

config.filesDir = await mkdtemp(join(tmpdir(), 'ov-store-'));
const pathOf = (sha: string) => join(config.filesDir, sha.slice(0, 2), sha);

describe('files at rest', () => {
  it('writes unreadable bytes under the hash of the plain ones and reads them back', async () => {
    const plain = Buffer.from('Kontoauszug von Frieda Mustermann');
    const sha = await putBlob(plain);
    expect(sha).toBe(sha256Of(plain));
    const disk = await readFile(pathOf(sha));
    expect(disk.subarray(0, 6).toString()).toBe('OVENC1');
    expect(disk.includes(Buffer.from('Mustermann'))).toBe(false);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('stores the same bytes once', async () => {
    const sha = await putBlob(Buffer.from('gleich'));
    const before = await readFile(pathOf(sha));
    expect(await putBlob(Buffer.from('gleich'))).toBe(sha);
    // A second write would carry a new random IV.
    expect((await readFile(pathOf(sha))).equals(before)).toBe(true);
  });

  it('still reads files stored in the clear before', async () => {
    const plain = Buffer.from('alte Datei');
    const sha = sha256Of(plain);
    await mkdir(join(config.filesDir, sha.slice(0, 2)), { recursive: true });
    await writeFile(pathOf(sha), plain);
    expect((await stat(pathOf(sha))).size).toBe(plain.length);
    expect((await getBlob(sha)).equals(plain)).toBe(true);
  });

  it('refuses changed bytes', async () => {
    const sha = await putBlob(Buffer.from('unverändert'));
    const disk = await readFile(pathOf(sha));
    disk[disk.length - 1]! ^= 1;
    await writeFile(pathOf(sha), disk);
    await expect(getBlob(sha)).rejects.toMatchObject({ type: 'integrity' });
  });
});
