// The Place and Lines steps end to end: find a place, its systems by mode, lines from two
// systems, both credited on the poster, then on to Stops. Two systems need live data, so our /api
// is stubbed in the page, answering as a server with Transitland and Geoapify keys would (made-up
// BVG U-Bahn and S-Bahn lines around Kreuzberg). The same flow on the bundled sample, with no
// stubs, is in editor.spec.ts.
import type { Page } from '@playwright/test';
import { onThePoster } from './editor-steps';
import { expect, test } from './fixtures';

const BVG = {
  id: 'o-u33d-bvg',
  name: 'Berliner Verkehrsbetriebe',
  shortName: 'BVG',
  place: 'Berlin, Germany',
  source: 'transitland',
  attribution: 'Data: BVG, CC-BY-4.0. Via Transitland (transit.land/terms).',
};
const SBAHN = {
  id: 'o-u33-sbahnberlin',
  name: 'S-Bahn Berlin',
  shortName: 'S-Bahn Berlin',
  place: 'Berlin, Germany',
  source: 'transitland',
  attribution: 'Data: S-Bahn Berlin, CC-BY-4.0. Via Transitland (transit.land/terms).',
};
const KREUZBERG = {
  name: 'Kreuzberg',
  detail: 'Neighbourhood · Berlin, Germany',
  kind: 'neighbourhood',
  center: [13.403, 52.4986],
  bbox: [13.368, 52.486, 13.444, 52.508],
};

type Line = [id: string, network: string, name: string, longName: string, mode: string];
const LINES: Line[] = [
  ['1001', BVG.id, 'U1', 'Uhlandstr. – Warschauer Str.', 'subway'],
  ['1002', BVG.id, 'U2', 'Pankow – Ruhleben', 'subway'],
  ['1010', BVG.id, 'U10', 'Somewhere – Elsewhere', 'subway'],
  ['1100', BVG.id, 'M10', 'Hauptbahnhof – Warschauer Str.', 'tram'],
  ['2041', SBAHN.id, 'S41', 'Ring clockwise', 'rail'],
];
const summary = ([id, networkId, shortName, longName, mode]: Line) => ({
  id,
  onestopId: null,
  networkId,
  shortName,
  longName,
  mode,
  color: shortName === 'U1' ? '#7dad4c' : null,
  textColor: null,
});
/** A short line through Kreuzberg, a little different for each line. */
const stations = (id: string): [string, number, number][] => {
  const k = Number(id) % 7;
  return [
    [`West ${id}`, 13.37, 52.49 + k * 0.002],
    [`Middle ${id}`, 13.4, 52.497 + k * 0.001],
    [`East ${id}`, 13.44, 52.5 + k * 0.002],
  ];
};

const line = (q: URLSearchParams) => LINES.find((l) => l[0] === q.get('route'));

/** Stubs our /api in the page, answering as a server with both keys would. */
async function stubApi(page: Page) {
  const answers: Record<string, (q: URLSearchParams) => unknown> = {
    '/api/status': () => ({ live: true }),
    '/api/places': (q) => ({
      places: /^kreuz/iu.test(q.get('text') ?? '') ? [KREUZBERG] : [],
      attribution: 'Powered by Geoapify · © OpenStreetMap contributors',
    }),
    '/api/area': () => ({
      systems: [
        { ...BVG, modes: ['subway', 'tram'], scope: 'local', attribution: undefined },
        { ...SBAHN, modes: ['rail'], scope: 'local', attribution: undefined },
        {
          source: 'transitland',
          id: 'o-u0-flixbus',
          name: 'Flixbus',
          shortName: null,
          modes: ['coach'],
          scope: 'long-distance',
          place: null,
        },
      ],
    }),
    '/api/network': (q) => ({
      network: q.get('id') === SBAHN.id ? SBAHN : BVG,
      attributionComplete: true,
    }),
    '/api/routes': (q) => ({
      routes: LINES.filter((l) => l[1] === q.get('network')).map(summary),
    }),
    '/api/route-geometry': (q) => ({
      routeId: q.get('route'),
      geometry: {
        type: 'MultiLineString',
        coordinates: [stations(line(q)?.[0] ?? '0').map(([, lon, lat]) => [lon, lat])],
      },
    }),
    '/api/stops': (q) => ({
      stops: stations(line(q)?.[0] ?? '0').map(([name, lon, lat], i) => ({
        id: `${q.get('route')}-${i}`,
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

test('place, then lines from two systems, both credited, then on to Stops', async ({ page }) => {
  await stubApi(page);
  await page.goto('/editor?new=1&background=plain');
  await expect(page.getByRole('heading', { name: 'Where do you ride?' })).toBeVisible();

  // Find a place: suggestions with Geoapify's credit.
  await page.getByRole('combobox', { name: 'Find a place' }).fill('Kreuz');
  const option = page.getByRole('option', { name: /Kreuzberg/ });
  await expect(option).toContainText('Neighbourhood · Berlin, Germany');
  await expect(page.getByTestId('places-credit')).toHaveText(
    'Powered by Geoapify · © OpenStreetMap contributors',
  );
  await option.click();
  const poster = page.getByTestId('poster-view');
  await expect(poster).toContainText(/52\.49\d{2}°\sN/);

  // The area's systems by mode; long distance folded.
  const modes = page.getByRole('list', { name: 'Transit by mode' }).getByRole('listitem');
  await expect(modes).toHaveCount(3);
  await expect(modes.nth(0)).toContainText('Metro');
  await expect(modes.nth(0)).toContainText('BVG');
  await expect(modes.nth(1)).toContainText('S-Bahn Berlin');
  await expect(page.getByRole('button', { name: /Long distance: Flixbus/ })).toBeVisible();

  // Metro: type "U", add U1.
  await page.getByRole('button', { name: 'Metro Lines' }).click();
  await expect(page.getByRole('heading', { name: 'Pick your lines' })).toBeVisible();
  await expect(page.getByText(/Kreuzberg, Berlin ·/)).toBeVisible();
  await page.getByRole('searchbox', { name: 'Find a metro line' }).fill('U');
  const metro = page.getByRole('list', { name: 'Metro lines' }).getByRole('listitem');
  await expect(metro).toHaveCount(3);
  await expect(metro.nth(2)).toContainText('U10');
  const u1 = page.getByRole('button', { name: 'Add U1', exact: true });
  await u1.click();
  await expect(u1).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });
  await expect(u1).toHaveText('Added');

  // Rail: S41 of the other system.
  await page.getByRole('tab', { name: 'Rail' }).click();
  const s41 = page.getByRole('button', { name: 'Add S41', exact: true });
  await s41.click();
  await expect(s41).toHaveAttribute('aria-pressed', 'true', { timeout: 15_000 });

  // Both on the poster, both credited, the Transitland credit once.
  await expect(onThePoster(page)).toHaveCount(2);
  await expect(page.getByText(/On the poster · 2 lines · 2 systems/i)).toBeVisible();
  await expect(poster).toContainText('Data: BVG, CC-BY-4.0. · Data: S-Bahn Berlin, CC-BY-4.0.');
  // (The credit wraps on the poster: the line break may fall before the URL.)
  await expect(poster).toContainText(/Via Transitland\s*\(transit\.land\/terms\)\./);
  const inspector = page.getByTestId('inspector');
  await expect(inspector).toContainText('Kreuzberg, Berlin');
  await expect(inspector).toContainText('Berliner Verkehrsbetriebe, S-Bahn Berlin');
  await expect(page.getByRole('banner')).toContainText('Kreuzberg');

  await page.getByRole('button', { name: /^Next: Stops/ }).click();
  await expect(page.getByRole('heading', { name: 'Choose stops' })).toBeVisible();
});

test('after a pan, "Search this area" asks again for the new area', async ({ page }) => {
  await stubApi(page);
  const areas: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/area') areas.push(url.searchParams.get('bbox') ?? '');
  });
  await page.goto('/editor?new=1&background=plain');
  await page.getByRole('combobox', { name: 'Find a place' }).fill('Kreuz');
  await page.getByRole('option', { name: /Kreuzberg/ }).click();
  await expect(page.getByRole('list', { name: 'Transit by mode' })).toBeVisible();
  await expect(page.getByText(/The poster’s map is the search area/)).toBeVisible();
  expect(areas).toHaveLength(1);

  // Drag the poster's map: no new call until the user asks.
  await expect(page.getByTestId('poster-map')).toHaveAttribute('data-status', 'ready');
  const map = await page.getByTestId('poster-map').boundingBox();
  if (!map) throw new Error('no map');
  const from = { x: map.x + map.width / 2, y: map.y + map.height * 0.6 };
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  await page.mouse.move(from.x + 160, from.y + 90, { steps: 8 });
  await page.mouse.up();
  const again = page.getByRole('button', { name: 'Search this area' });
  await expect(again).toBeVisible();
  expect(areas).toHaveLength(1);
  await again.click();
  await expect(again).toBeHidden();
  await expect.poll(() => areas.length).toBe(2);
  expect(areas[1]).not.toBe(areas[0]);
});
