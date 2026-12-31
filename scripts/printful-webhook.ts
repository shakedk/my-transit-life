// `pnpm shop:printful-webhook <site origin> [--apply]`: points Printful's webhooks for the
// "Transit Life" store at our route (docs/v2/DEPLOY.md, "Printful webhook").
//   - Without PRINTFUL_WEBHOOK_SECRET it prints a new secret: store it (App Hosting secret
//     printful-webhook-secret, and .env.local), then run again.
//   - Without --apply it only shows what it would send (the secret hidden).
// Needs PRINTFUL_API_TOKEN. Printful keeps one webhook URL per store: this replaces any other.

import { randomBytes } from 'node:crypto';

const TYPES = ['package_shipped', 'order_updated', 'order_failed', 'order_canceled'];

const origin = process.argv[2];
const apply = process.argv.includes('--apply');
if (!origin || !/^https:\/\/[a-z0-9.-]+(?::[0-9]+)?$/u.test(origin)) {
  console.error('Give the site origin, such as: pnpm shop:printful-webhook https://transitlife.co');
  process.exit(1);
}
const secret = process.env['PRINTFUL_WEBHOOK_SECRET']?.trim();
if (!secret) {
  console.log(
    `New secret (store it as PRINTFUL_WEBHOOK_SECRET, then run again):\n${randomBytes(32).toString('base64url')}`,
  );
  process.exit(0);
}
const token = process.env['PRINTFUL_API_TOKEN']?.trim();
if (!token) {
  console.error('Set PRINTFUL_API_TOKEN.');
  process.exit(1);
}

const url = `${origin}/api/shop/printful/webhook?secret=${encodeURIComponent(secret)}`;
console.log(`Webhook: ${origin}/api/shop/printful/webhook?secret=… for ${TYPES.join(', ')}`);
if (!apply) {
  console.log('Dry run: add --apply to send it to Printful.');
  process.exit(0);
}
const response = await fetch('https://api.printful.com/webhooks', {
  method: 'POST',
  headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
  body: JSON.stringify({ url, types: TYPES }),
});
console.log(
  response.ok ? 'Printful saved the webhook.' : `Printful refused it: HTTP ${response.status}`,
);
process.exit(response.ok ? 0 : 1);
