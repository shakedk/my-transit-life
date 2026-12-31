import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  fileInviteStore,
  hashInviteCode,
  inviteFileSchema,
  memoryInviteStore,
  newInviteCode,
  normalizeInviteCode,
} from './invites';

const NOW = new Date('2026-12-31T12:00:00Z');

describe('invite codes', () => {
  it('are 12 characters of Crockford base 32 in three groups, and differ', () => {
    const codes = Array.from({ length: 50 }, newInviteCode);
    for (const code of codes) {
      expect(code).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}-[0-9A-HJKMNP-TV-Z]{4}$/u);
      expect(normalizeInviteCode(code)).toBe(code.replaceAll('-', ''));
    }
    expect(new Set(codes).size).toBe(50);
  });

  it('read the way people type them', () => {
    expect(normalizeInviteCode(' 7kq2-m9xd 4trb ')).toBe('7KQ2M9XD4TRB');
    // O reads as 0; I and L read as 1.
    expect(normalizeInviteCode('OIL0-0000-0000')).toBe('011000000000');
    expect(hashInviteCode('7kq2 m9xd 4trb')).toBe(hashInviteCode('7KQ2-M9XD-4TRB'));
  });

  it('refuse anything that cannot be a code', () => {
    expect(normalizeInviteCode('7KQ2-M9XD')).toBeNull();
    expect(normalizeInviteCode('7KQ2-M9XD-4TRBX')).toBeNull();
    // U is not in the alphabet.
    expect(normalizeInviteCode('UUUU-UUUU-UUUU')).toBeNull();
    expect(hashInviteCode('')).toBeNull();
  });

  it('hash to 64 hex characters, never the code itself', () => {
    const hash = hashInviteCode('7KQ2-M9XD-4TRB');
    expect(hash).toMatch(/^[0-9a-f]{64}$/u);
    expect(hash).not.toContain('7KQ2');
  });
});

describe('the memory invite store', () => {
  it('gives each code to one order, and lets that order send it again', async () => {
    const hash = hashInviteCode(newInviteCode()) ?? '';
    const store = memoryInviteStore([hash]);
    expect(await store.redeem('0'.repeat(64), 'order-a', NOW)).toBe('unknown');
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('ok');
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('ok');
    expect(await store.redeem(hash, 'order-b', NOW)).toBe('used');
  });

  it('adds new codes, and ignores a hash it has', async () => {
    const hash = hashInviteCode(newInviteCode()) ?? '';
    const store = memoryInviteStore();
    await store.add([hash, hash], NOW);
    expect(await store.redeem(hash, 'order-a', NOW)).toBe('ok');
    await store.add([hash], NOW);
    expect(await store.redeem(hash, 'order-b', NOW)).toBe('used');
  });
});

describe('the file invite store', () => {
  let dir: string | null = null;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = null;
  });
  async function path() {
    dir = await mkdtemp(join(tmpdir(), 'invites-'));
    return join(dir, 'nested', 'invites.json');
  }

  it('knows no codes before the file exists', async () => {
    expect(await fileInviteStore(await path()).redeem('0'.repeat(64), 'a', NOW)).toBe('unknown');
  });

  it('keeps hashes and uses in a private file that a second store reads', async () => {
    const file = await path();
    const code = newInviteCode();
    const hash = hashInviteCode(code) ?? '';
    await fileInviteStore(file).add([hash], NOW);
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect(await readFile(file, 'utf8')).not.toContain(code.replaceAll('-', ''));

    // Another process (the server) reads what the script wrote.
    const server = fileInviteStore(file);
    expect(await server.redeem(hash, 'order-a', NOW)).toBe('ok');
    const saved = inviteFileSchema.parse(JSON.parse(await readFile(file, 'utf8')));
    expect(saved.invites).toEqual([
      { hash, createdAt: NOW.toISOString(), usedBy: 'order-a', usedAt: NOW.toISOString() },
    ]);
    expect(await fileInviteStore(file).redeem(hash, 'order-b', NOW)).toBe('used');
  });

  it('gives a code to only one of two orders that send it at the same moment', async () => {
    const file = await path();
    const hash = hashInviteCode(newInviteCode()) ?? '';
    const store = fileInviteStore(file);
    await store.add([hash], NOW);
    const results = await Promise.all([
      store.redeem(hash, 'order-a', NOW),
      store.redeem(hash, 'order-b', NOW),
    ]);
    expect(results.toSorted()).toEqual(['ok', 'used']);
  });

  it('refuses a damaged file rather than starting over', async () => {
    const file = await path();
    await fileInviteStore(file).add([], NOW);
    await writeFile(file, '{"invites": "no"}');
    await expect(fileInviteStore(file).redeem('0'.repeat(64), 'a', NOW)).rejects.toThrow(/invites/);
  });
});
