// `pnpm shop:invites [count]`: makes new invite codes for the free phase (docs/v2/SHOP.md).
// It prints the codes once and stores only their hashes: in SHOP_INVITES_FILE (default
// .shop/invites.json, which git ignores), or with SHOP_STORE=firestore in Firestore (collection
// shop_invites; your Google credentials: gcloud auth application-default login). Send each code
// to one person: anyone with a code gets one free print. The codes cannot be shown again.

import {
  DEFAULT_INVITES_FILE,
  fileInviteStore,
  firestoreInviteStore,
  hashInviteCode,
  newInviteCode,
  type InviteStore,
} from '../src/server/shop/invites.ts';

const MAX_COUNT = 100;

const raw = process.argv[2] ?? '1';
const count = Number(raw);
if (!/^[0-9]+$/u.test(raw) || count < 1 || count > MAX_COUNT) {
  console.error(`Give a count from 1 to ${MAX_COUNT}, such as: pnpm shop:invites 5`);
  process.exit(1);
}

let store: InviteStore;
let where: string;
if (process.env['SHOP_STORE']?.trim() === 'firestore') {
  const { Firestore } = await import('@google-cloud/firestore');
  store = firestoreInviteStore(new Firestore());
  where = 'Firestore (shop_invites)';
} else {
  where = process.env['SHOP_INVITES_FILE']?.trim() || DEFAULT_INVITES_FILE;
  store = fileInviteStore(where);
}

const codes = Array.from({ length: count }, newInviteCode);
const hashes = codes.map((code) => hashInviteCode(code)).filter((hash) => hash !== null);
await store.add(hashes, new Date());

console.log(codes.join('\n'));
console.error(`\n${count} new code(s). Their hashes are in ${where}. Copy the codes now.`);
