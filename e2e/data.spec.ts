// Data layer, end to end against the production build: the bundled samples are served, the
// /api proxy checks its input before anything else, and without a Transitland key it answers
// "unavailable" (the client then uses the samples). Nothing here reaches Transitland: inputs are
// refused first, and the one live call runs only when the server has no key.
import { z } from 'zod';
import { expect, test } from './fixtures';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';

const indexSchema = z.object({
  networks: z.array(
    z.object({
      network: z.object({ id: z.string(), attribution: z.string() }),
      files: z.array(z.string()),
    }),
  ),
});
const statusSchema = z.object({ live: z.boolean() });
const errorSchema = z.object({ error: z.object({ code: z.string(), message: z.string() }) });

test('the sample networks are served with their credits', async ({ request }) => {
  const index = await request.get('/samples/index.json');
  expect(index.status()).toBe(200);
  const body = indexSchema.parse(await index.json());
  expect(body.networks.map((n) => n.network.id)).toEqual([`${BVG}~sample`]);
  expect(body.networks[0]?.network.attribution).toContain('DELFI');
  const files = body.networks.flatMap((n) => n.files);
  const statuses = await Promise.all(
    files.map(async (file) => (await request.get(`/samples/${file}`)).status()),
  );
  expect(statuses).toEqual(files.map(() => 200));
  expect((await request.get('/samples/ATTRIBUTION.md')).status()).toBe(200);
});

test('/api/status says whether live data is on, uncached', async ({ request }) => {
  const response = await request.get('/api/status');
  expect(response.status()).toBe(200);
  expect(response.headers()['cache-control']).toBe('no-store');
  expect(statusSchema.safeParse(await response.json()).success).toBe(true);
});

test('a production build limits every client (the dev-server bypass is compiled out)', async ({
  request,
}) => {
  // e2e runs `next start` on a `next build`: NODE_ENV is "production" in the bundle itself.
  const body = z
    .object({ clientLimits: z.boolean() })
    .parse(await (await request.get('/api/status')).json());
  expect(body.clientLimits).toBe(true);
});

for (const path of [
  '/api/networks?search=a',
  '/api/networks?search=bvg&apikey=x',
  '/api/networks?search=bvg&search=mta',
  '/api/network?id=bvg',
  '/api/routes?network=../../etc/passwd',
  '/api/route-geometry?route=r-u33d-m8',
  '/api/stops?route=1%3B2',
]) {
  test(`${path} is refused with 400 before any upstream call`, async ({ request }) => {
    const response = await request.get(path);
    expect(response.status()).toBe(400);
    expect(response.headers()['cache-control']).toBe('no-store');
    expect(errorSchema.parse(await response.json()).error.code).toBe('invalid-input');
  });
}

test('without a key, live routes answer 503 "unavailable"', async ({ request }) => {
  const status = statusSchema.parse(await (await request.get('/api/status')).json());
  test.skip(status.live, 'this server has a Transitland key; e2e never calls Transitland');
  const response = await request.get(`/api/routes?network=${BVG}`);
  expect(response.status()).toBe(503);
  expect(errorSchema.parse(await response.json()).error.code).toBe('unavailable');
});

test('the app page may fetch our API and the samples (CSP connect-src)', async ({ page }) => {
  await page.goto('/editor');
  const statuses = await page.evaluate(async () => {
    const urls = ['/api/status', '/samples/index.json'];
    return Promise.all(urls.map(async (url) => (await fetch(url)).status));
  });
  expect(statuses).toEqual([200, 200]);
});
