import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

describe('deploy/compose.yml', () => {
  it('passes every server setting from deploy/.env to the app', () => {
    const read = new Set([...readFileSync(join(root, 'src/server/config.ts'), 'utf8').matchAll(/env\.([A-Z_]+)/g)].map((m) => m[1] as string));
    const compose = readFileSync(join(root, 'deploy/compose.yml'), 'utf8');
    const app = compose.slice(compose.indexOf('\n  app:'), compose.indexOf('\n  db:'));
    // Fixed by the image (Dockerfile ENV) or the build, not meant to be changed on a server.
    const fixed = ['PORT', 'FILES_DIR', 'WEB_DIST', 'NODE_ENV'];
    const missing = [...read].filter((k) => !fixed.includes(k) && !new RegExp(`^ {6}${k}:`, 'm').test(app));
    expect(missing).toEqual([]);
  });
});

describe('ovctl smtp_url', () => {
  const smtpUrl = (...args: string[]) =>
    execFileSync('bash', ['-c', 'source ./ovctl && smtp_url "$@"', 'ovctl', ...args], {
      cwd: root,
      env: { ...process.env, BACKUP_DIR: mkdtempSync(join(tmpdir(), 'ovctl-')) },
      encoding: 'utf8',
    }).trim();

  it('encodes special characters in user and password', () => {
    const url = smtpUrl('smtp.example.org:587', 'kasse@verein.de', 'p@ss:w/rd$ä%#? x');
    expect(url).toBe('smtp://kasse%40verein.de:p%40ss%3Aw%2Frd%24%C3%A4%25%23%3F%20x@smtp.example.org:587');
    const parsed = new URL(url);
    expect(decodeURIComponent(parsed.username)).toBe('kasse@verein.de');
    expect(decodeURIComponent(parsed.password)).toBe('p@ss:w/rd$ä%#? x');
    expect(parsed.host).toBe('smtp.example.org:587');
  });

  it('uses smtps on port 465 and leaves out empty credentials', () => {
    expect(smtpUrl('mail.example.org:465', 'u', 'p')).toBe('smtps://u:p@mail.example.org:465');
    expect(smtpUrl('relay.local:25', '')).toBe('smtp://relay.local:25');
  });
});
