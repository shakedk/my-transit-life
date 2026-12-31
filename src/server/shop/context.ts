// The shop's context for the route handlers, built once per server process from the
// environment. The shop is off unless SHOP_ENABLED=1. SHOP_MODE=free is the free phase: invite
// codes (from SHOP_INVITES_FILE) instead of payments, and drafts at Printful for the owner to
// approve. Until the owner has partner accounts (docs/v2/SHOP.md) it always uses fake providers
// and print partners, which take no money and print nothing; orders and print files live in
// this process's memory.

import { Firestore } from '@google-cloud/firestore';
import { Storage } from '@google-cloud/storage';
import { isSampleNetworkId, sampleIndexSchema } from '@/data/sample-provider';
import sampleIndexJson from '../../../public/samples/index.json';
import { apiContext } from '../context';
import { trustProxyFromEnv } from '../client-address';
import { RateLimiter } from '../rate-limit';
import { cloudFileStore } from './cloud-files';
import { memoryFileStore } from './files';
import type { ShopContext } from './handlers';
import { firestoreOrderStore } from './firestore-store';
import { DEFAULT_INVITES_FILE, fileInviteStore, firestoreInviteStore } from './invites';
import { printfulPartner } from './printful';
import { fakePaymentProvider, fakePrintPartner } from './providers';
import { routedPrintPartner } from './routing';
import { createShopService, type SystemLookup } from './service';
import { memoryOrderStore } from './store';
import { NO_TURNSTILE, turnstile } from './turnstile';

/** Shop requests per client: a burst of 30, then one every 2 s (an order takes about 4). */
export const SHOP_LIMIT = { capacity: 30, refillPerSecond: 0.5 } as const;

const sampleIndex = sampleIndexSchema.parse(sampleIndexJson);

/** A system's name and license answer: the bundled sample's, or Transitland's (cached a day). */
export const lookupSystem: SystemLookup = async (networkId) => {
  if (isSampleNetworkId(networkId)) {
    const found = sampleIndex.networks.find((n) => n.network.id === networkId);
    if (!found) throw new Error('No such sample network');
    return found.network;
  }
  const service = apiContext().service;
  if (!service) throw new Error('No live data on this server');
  return (await service.getNetwork(networkId)).network;
};

let shared: ShopContext | undefined;

const log = (message: string) => console.warn(`[shop] ${message}`);

export function shopContext(): ShopContext {
  if (shared) return shared;
  const enabled = process.env['SHOP_ENABLED'] === '1';
  const secret = process.env['TURNSTILE_SECRET_KEY']?.trim();
  const free = process.env['SHOP_MODE']?.trim() === 'free';
  // Firestore keeps orders and codes across restarts and instances; memory and a file do not.
  const db =
    enabled && process.env['SHOP_STORE']?.trim() === 'firestore'
      ? new Firestore({ ignoreUndefinedProperties: true })
      : null;
  const token = process.env['PRINTFUL_API_TOKEN']?.trim();
  const bucket = process.env['PRINT_FILES_BUCKET']?.trim();
  const files = bucket ? cloudFileStore(new Storage().bucket(bucket)) : memoryFileStore();
  // Real Printful needs a print file URL it can download: memory files have none.
  const realPrintful = Boolean(token) && files.publicUrls;
  if (enabled && token && !realPrintful) {
    log(
      'PRINTFUL_API_TOKEN is set, but print files have no public URL (no bucket): Printful stays fake.',
    );
  }
  const printful =
    token && realPrintful ? printfulPartner({ token }) : fakePrintPartner('printful');
  const shop = enabled
    ? createShopService({
        store: db ? firestoreOrderStore(db) : memoryOrderStore(),
        files,
        payment: fakePaymentProvider(),
        // Both partners, one chosen per order (routing.ts); Prodigi is fake until its key exists.
        print: routedPrintPartner({ printful, prodigi: fakePrintPartner('prodigi') }, log),
        turnstile: secret ? turnstile(secret) : NO_TURNSTILE,
        systems: lookupSystem,
        uploadUrl: (id) => `/api/shop/orders/${id}/file`,
        // Free orders go to Printful only: its drafts are the owner's approval step.
        free: free
          ? {
              invites: db
                ? firestoreInviteStore(db)
                : fileInviteStore(process.env['SHOP_INVITES_FILE']?.trim() || DEFAULT_INVITES_FILE),
              print: printful,
            }
          : undefined,
        // Webhooks read orders back from the partner that took them.
        partners: [printful],
        // Nothing real happens while the parts the shop uses are fake.
        test: !(free && realPrintful),
        log,
      })
    : null;
  if (shop) {
    log(
      shop.isTest()
        ? `The shop is on (${shop.mode()}), with fake providers: nothing is sold or printed.`
        : `The shop is on (${shop.mode()}), with real Printful drafts.`,
    );
  }
  shared = {
    shop,
    limiter: new RateLimiter(SHOP_LIMIT),
    trustProxy: trustProxyFromEnv(process.env),
    siteUrl: process.env['SITE_URL']?.trim() || null,
    printfulWebhookSecret: process.env['PRINTFUL_WEBHOOK_SECRET']?.trim() || null,
    log,
  };
  return shared;
}
