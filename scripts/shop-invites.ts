// `pnpm shop:invites [count]`: makes new invite codes for the free phase (docs/v2/SHOP.md).
// It prints the codes once and stores only their hashes, in SHOP_INVITES_FILE (default
// .shop/invites.json, which git ignores). Send each code to one person: anyone with a code gets
// one free print. The codes cannot be shown again.

import {
  DEFAULT_INVITES_FILE,
  fileInviteStore,
  hashInviteCode,
  newInviteCode,
} from '../src/server/shop/invites.ts';

const MAX_COUNT = 100;

const raw = process.argv[2] ?? '1';
const count = Number(raw);
if (!/^[0-9]+$/u.test(raw) || count < 1 || count > MAX_COUNT) {
  console.error(`Give a count from 1 to ${MAX_COUNT}, such as: pnpm shop:invites 5`);
  process.exit(1);
}

const path = process.env['SHOP_INVITES_FILE']?.trim() || DEFAULT_INVITES_FILE;
const codes = Array.from({ length: count }, newInviteCode);
const hashes = codes.map((code) => hashInviteCode(code)).filter((hash) => hash !== null);
await fileInviteStore(path).add(hashes, new Date());

console.log(codes.join('\n'));
console.error(`\n${count} new code(s). Their hashes are in ${path}. Copy the codes now.`);
