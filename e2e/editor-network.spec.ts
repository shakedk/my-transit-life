// Adding systems by operator name (the Place step's "Search by operator name instead"; plain
// background): the map moves to the network's city, the poster's text follows the network unless
// the user wrote their own, a second network keeps the first one's lines (one poster, several
// systems, both credited), and the line list shows each line in the color it has on the poster.
// The one bundled sample is
// Berlin, so the other network is a live one: our /api answers are stubbed in the page (a tiny
// made-up Bakerloo line), which also checks that a live network (here London) still works.
import type { Page } from '@playwright/test';
import { addLines, step } from './editor-steps';
import { expect, test } from './fixtures';

/** Picks a network by operator: a bundled sample from its list, or a live one by searching. */
async function pick(page: Page, name: RegExp, search?: string) {
  await step(page, 1).click();
  const byOperator = page.getByRole('button', { name: 'Search by operator name instead' });
  if ((await byOperator.getAttribute('aria-expanded')) !== 'true') await byOperator.click();
  let list = page.getByTestId('sample-networks');
  if (search) {
    await page.getByRole('searchbox', { name: 'Search operators' }).fill(search);
    list = page.getByTestId('search-results');
  }
  await list.getByRole('button', { name }).click();
  await expect(page.getByRole('heading', { name: 'Pick your lines' })).toBeVisible();
}

const LIVE_ID = 'o-gcpv-londonundergroundtfl';
const live = {
  id: LIVE_ID,
  name: 'London Underground (TfL)',
  shortName: null,
  place: 'London, United Kingdom',
  source: 'transitland',
  attribution: 'Test data. Via Transitland (transit.land/terms).',
};
const line = {
  id: '171698108',
  onestopId: 'r-gcpv-bakerloo',
  networkId: LIVE_ID,
  shortName: 'Bakerloo',
  longName: '',
  mode: 'subway',
  color: null,
  textColor: null,
};
const stations: [string, number, number][] = [
  ['Queens Park', -0.2048, 51.5341],
  ['Paddington', -0.1756, 51.5154],
  ['Baker Street', -0.1571, 51.5226],
  ['Oxford Circus', -0.1415, 51.5152],
  ['Waterloo', -0.1145, 51.5033],
  ['Elephant & Castle', -0.1004, 51.4948],
];

/** Stubs our /api in the page, answering as a server with a Transitland key would. */
async function stubLiveApi(page: Page) {
  const answers: Record<string, (query: URLSearchParams) => unknown> = {
    '/api/status': () => ({ live: true }),
    '/api/networks': (q) => ({ networks: /london/iu.test(q.get('search') ?? '') ? [live] : [] }),
    '/api/network': () => ({ network: live, attributionComplete: true }),
    '/api/routes': () => ({ routes: [line] }),
    '/api/route-geometry': () => ({
      routeId: line.id,
      geometry: {
        type: 'MultiLineString',
        coordinates: [stations.map(([, lon, lat]) => [lon, lat])],
      },
    }),
    '/api/stops': () => ({
      stops: stations.map(([name, lon, lat], i) => ({
        id: String(i + 1),
        onestopId: null,
        name,
        station: null,
        position: [lon, lat],
      })),
    }),
  };
  // Registered after the shared fixture's route, so it answers first.
  await page.route('**/api/**', (route) => {
    const url = new URL(route.request().url());
    const answer = answers[url.pathname];
    return answer
      ? route.fulfill({ json: answer(url.searchParams) })
      : route.fulfill({
          status: 404,
          json: { error: { code: 'not-found', message: 'Not here.' } },
        });
  });
}

test('a picked network frames its city, and the text follows the network', async ({ page }) => {
  await stubLiveApi(page);
  await page.goto('/editor?new=1&background=plain');
  const poster = page.getByTestId('poster-view');

  await pick(page, /London Underground/, 'London');
  // The facts line shows the map's center: London, before any route is on the poster.
  await expect(poster).toContainText(/51\.\d{4}°\sN/, { timeout: 15_000 });
  await expect(page.getByRole('banner')).toContainText('London Underground (TfL)');

  // Another network before any route: the first one goes, the text it gave follows the new one.
  await pick(page, /Berliner Verkehrsbetriebe/);
  await expect(page.getByRole('banner')).not.toContainText('London');
  await expect(poster).toContainText(/52\.\d{4}°\sN/, { timeout: 15_000 });
  await step(page, 4).click();
  const title = page.getByRole('textbox', { name: 'Title', exact: true });
  const subtitle = page.getByRole('textbox', { name: 'Subtitle' });
  await expect(title).toHaveValue('Berlin');
  await expect(subtitle).toHaveValue('Berliner Verkehrsbetriebe');
  await expect(page.getByRole('banner')).toContainText('Berliner Verkehrsbetriebe');

  // Text the user wrote stays.
  await title.fill('Our trip');
  await pick(page, /London Underground/, 'London');
  await step(page, 4).click();
  await expect(title).toHaveValue('Our trip');
  await expect(subtitle).toHaveValue('London Underground (TfL)');
});

test('the line list shows the color a line has on the poster', async ({ page }) => {
  await page.goto('/editor?new=1&background=plain');
  await pick(page, /Berliner Verkehrsbetriebe/);
  await page.getByRole('tab', { name: 'Tram' }).click();
  const add = page.getByRole('button', { name: 'Add M1', exact: true });
  const m1 = page
    .getByRole('list', { name: 'Tram lines' })
    .getByRole('listitem')
    .filter({ has: add });
  // Trams have no color in the feed: no made-up badge color before one is picked.
  const badge = m1.getByText('M1', { exact: true });
  await expect(badge).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await add.click();
  await expect(add).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  const onPoster = page
    .getByRole('list', { name: 'On the poster', exact: true })
    .getByText('M1', { exact: true })
    .first(); // the badge
  const color = await onPoster.evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(color).not.toBe('rgb(255, 255, 255)');
  await expect(badge).toHaveCSS('background-color', color);
});

test('a second network keeps the routes of the first, and both are credited', async ({ page }) => {
  await stubLiveApi(page);
  await page.goto('/editor?new=1&background=plain');
  const poster = page.getByTestId('poster-view');

  await pick(page, /London Underground/, 'London');
  const bakerloo = page.getByRole('button', { name: 'Add Bakerloo', exact: true });
  await bakerloo.click();
  await expect(bakerloo).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });

  await pick(page, /Berliner Verkehrsbetriebe/);
  await expect(page.getByRole('banner')).toContainText(
    'London Underground (TfL) + Berliner Verkehrsbetriebe',
  );
  const onPoster = page.getByRole('list', { name: 'On the poster', exact: true });
  await expect(onPoster).toContainText('Bakerloo');
  // Only London has routes: only its credit is on the poster.
  await expect(poster).toContainText('Test data. Via Transitland (transit.land/terms).');
  await expect(poster).not.toContainText('DELFI');

  await addLines(page, ['U2']);
  await expect(onPoster).toContainText('Bakerloo');
  // Each credit once; the Transitland credit once, at the end (networkCredit).
  await expect(poster).toContainText('Test data. · ');
  await expect(poster).toContainText('Via Transitland (transit.land/terms).');
  await expect(poster).toContainText('DELFI');
});
