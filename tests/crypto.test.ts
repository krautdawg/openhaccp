import { describe, expect, it } from 'vitest';
import { decrypt, decryptBytes, encrypt, encryptBytes } from '../src/server/crypto.ts';

describe('field encryption', () => {
  it('round-trips and refuses a truncated GCM tag', () => {
    expect(decrypt(encrypt('geheim'))).toBe('geheim');
    // iv (12) + first 4 tag bytes of an empty plaintext: a short tag must not verify.
    const short = Buffer.from(encrypt('').slice(3), 'base64').subarray(0, 16);
    expect(() => decrypt('v1:' + short.toString('base64'))).toThrow();
    expect(() => decryptBytes(encryptBytes(Buffer.alloc(0)).subarray(0, 16))).toThrow();
  });
});
