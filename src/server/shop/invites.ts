// Invite codes for the free phase (docs/v2/SHOP.md, "Free first phase"). The owner makes codes
// with `pnpm shop:invites <count>` and sends them; each code gets one free print. The server keeps
// only each code's SHA-256 hash (a code has 60 random bits, so a fast hash is enough), and marks
// it used by one order. A repeat by the same order is not a second use.
//
// This file imports only Node and Zod (no `@/` paths, types aside): scripts/shop-invites.ts runs
// it directly.

import { createHash, randomBytes } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { z } from 'zod';
// A type only: erased when the script runs this file directly.
import type { FirestoreLike } from './firestore-store';

/** Crockford's base 32: no I, L, O or U, so a code is easy to read and type. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
/** 12 characters × 5 bits = 60 random bits. */
const CODE_LENGTH = 12;

/** A new code, such as `7KQ2-M9XD-4TRB`. */
export function newInviteCode(): string {
  // 32 divides 256, so `byte % 32` has no bias.
  const chars = [...randomBytes(CODE_LENGTH)].map((byte) => ALPHABET[byte % 32]).join('');
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8)}`;
}

/**
 * The code in its stored form: capitals, no spaces or dashes, and the letters people confuse
 * read as digits (O → 0, I and L → 1). Null when it cannot be a code.
 */
export function normalizeInviteCode(raw: string): string | null {
  const code = raw
    .toUpperCase()
    .replaceAll(/[\s-]/gu, '')
    .replaceAll('O', '0')
    .replaceAll(/[IL]/gu, '1');
  if (code.length !== CODE_LENGTH) return null;
  return /^[0-9A-HJKMNP-TV-Z]+$/u.test(code) ? code : null;
}

/** The stored hash of a code (hex), or null when it cannot be a code. */
export function hashInviteCode(raw: string): string | null {
  const code = normalizeInviteCode(raw);
  return code ? createHash('sha256').update(code).digest('hex') : null;
}

export type RedeemResult = 'ok' | 'unknown' | 'used';

export interface InviteStore {
  /** Adds new codes' hashes. */
  add(hashes: readonly string[], now: Date): Promise<void>;
  /**
   * Marks the code used by this order: `ok` when it was free or already this order's, `used`
   * when another order has it, `unknown` when there is no such code. Never interleaves.
   */
  redeem(hash: string, orderId: string, now: Date): Promise<RedeemResult>;
}

const inviteSchema = z.object({
  hash: z.string().regex(/^[0-9a-f]{64}$/u),
  createdAt: z.string(),
  usedBy: z.string().nullable(),
  usedAt: z.string().nullable(),
});
type Invite = z.infer<typeof inviteSchema>;

export const inviteFileSchema = z.object({ invites: z.array(inviteSchema) });
type InviteFile = z.infer<typeof inviteFileSchema>;

function addTo(invites: Invite[], hashes: readonly string[], now: Date): void {
  const known = new Set(invites.map((invite) => invite.hash));
  for (const hash of hashes) {
    if (known.has(hash)) continue;
    known.add(hash);
    invites.push({ hash, createdAt: now.toISOString(), usedBy: null, usedAt: null });
  }
}

/** Returns the result, and changes `invites` when the code is newly used. */
function redeemIn(invites: Invite[], hash: string, orderId: string, now: Date): RedeemResult {
  const invite = invites.find((candidate) => candidate.hash === hash);
  if (!invite) return 'unknown';
  if (invite.usedBy === null) {
    invite.usedBy = orderId;
    invite.usedAt = now.toISOString();
    return 'ok';
  }
  return invite.usedBy === orderId ? 'ok' : 'used';
}

/** Runs one task at a time, in order. */
function serial() {
  let last: Promise<unknown> = Promise.resolve();
  return <T>(task: () => Promise<T>): Promise<T> => {
    const next = last.then(task, task);
    last = next.catch(() => undefined);
    return next;
  };
}

/** Codes in this process's memory (tests). */
export function memoryInviteStore(hashes: readonly string[] = []): InviteStore {
  const invites: Invite[] = [];
  addTo(invites, hashes, new Date(0));
  return {
    add(more, now) {
      addTo(invites, more, now);
      return Promise.resolve();
    },
    redeem(hash, orderId, now) {
      return Promise.resolve(redeemIn(invites, hash, orderId, now));
    },
  };
}

/**
 * Codes in a JSON file (development and one server; Firestore replaces it before launch). Each
 * call reads the file again, so codes the script adds work at once. Writes go to a temporary file,
 * then replace the file in one step. Within one process, calls never interleave; the script and
 * a server writing at the same moment could lose a change (rare, development only).
 */
export function fileInviteStore(path: string): InviteStore {
  const queue = serial();
  async function read(): Promise<InviteFile> {
    try {
      return inviteFileSchema.parse(JSON.parse(await readFile(path, 'utf8')));
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
        return { invites: [] };
      }
      throw error;
    }
  }
  async function write(file: InviteFile): Promise<void> {
    await mkdir(dirname(path), { recursive: true });
    const temporary = `${path}.${randomBytes(4).toString('hex')}.tmp`;
    await writeFile(temporary, `${JSON.stringify(file, null, 2)}\n`, { mode: 0o600 });
    await rename(temporary, path);
  }
  return {
    add: (hashes, now) =>
      queue(async () => {
        const file = await read();
        addTo(file.invites, hashes, now);
        await write(file);
      }),
    redeem: (hash, orderId, now) =>
      queue(async () => {
        const file = await read();
        const before = file.invites.find((invite) => invite.hash === hash)?.usedBy;
        const result = redeemIn(file.invites, hash, orderId, now);
        if (result === 'ok' && before === null) await write(file);
        return result;
      }),
  };
}

export const INVITES_COLLECTION = 'shop_invites';

/**
 * Codes in Firestore (SHOP_STORE=firestore), collection `shop_invites`, one document per code
 * (id: its hash). A redeem runs in a transaction, so a code goes to one order even when two
 * orders send it at the same moment.
 */
export function firestoreInviteStore(
  db: FirestoreLike,
  collection = INVITES_COLLECTION,
): InviteStore {
  const ref = (hash: string) => db.collection(collection).doc(hash);
  return {
    add: (hashes, now) =>
      db.runTransaction(async (transaction) => {
        const fresh = [...new Set(hashes)];
        // Reads first, then writes (Firestore's rule for transactions).
        const snapshots = await Promise.all(fresh.map((hash) => transaction.get(ref(hash))));
        fresh.forEach((hash, i) => {
          if (snapshots[i]?.exists) return;
          transaction.set(ref(hash), {
            hash,
            createdAt: now.toISOString(),
            usedBy: null,
            usedAt: null,
          });
        });
      }),
    redeem: (hash, orderId, now) =>
      db.runTransaction(async (transaction): Promise<RedeemResult> => {
        const snapshot = await transaction.get(ref(hash));
        if (!snapshot.exists) return 'unknown';
        const invite = inviteSchema.safeParse(snapshot.data());
        if (!invite.success) throw new Error('A stored invite does not match the invite record');
        if (invite.data.usedBy === null) {
          transaction.update(ref(hash), { usedBy: orderId, usedAt: now.toISOString() });
          return 'ok';
        }
        return invite.data.usedBy === orderId ? 'ok' : 'used';
      }),
  };
}

/** Where the codes live when SHOP_INVITES_FILE is not set (git ignores `.shop/`). */
export const DEFAULT_INVITES_FILE = '.shop/invites.json';
