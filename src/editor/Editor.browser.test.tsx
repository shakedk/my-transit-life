// Runs in real Chromium: the whole editor on the data layer's real provider over fixture data
// (src/editor/testing/fixtures.ts: a sample network and a fake /api for two live ones, places
// and areas), so the steps run as in the app: place search with its credit, the poster's map as
// the search area, the area's systems by mode, lines from two systems (geometry + stops), the
// systems limit, operator search, stop presets, undo from the keyboard, style, stickers with
// flip, and autosave to IndexedDB.
import { clear } from 'idb-keyval';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { createPoster, PLAIN_BASEMAP, POSTER_LIMITS, type Poster } from '@/domain/poster';
import { networkCredit } from '@/poster/content';
import { isStopShown, setView } from './actions';
import { NetworkDataProvider } from './data/network-data';
import { assetsStore, postersStore, prefsStore } from './persistence/db';
import { loadPoster } from './persistence/posters';
import { BUILTIN_STICKERS } from './stickers/builtin';
import { useEditorStore } from './store';
import {
  fixturePosterRoute,
  fixtureProvider,
  LIVE_NETWORK,
  SAMPLE_NETWORK,
  SECOND_NETWORK,
  TESTVILLE,
  type FixtureProviderOptions,
} from './testing/fixtures';
import { useUiStore } from './ui-store';

const poster = () => useEditorStore.getState().poster;

// Next's <Link> reads `process.env`, which Next inlines at build time and Vite does not define:
// give the browser an empty one, then load the editor.
if (!('process' in globalThis)) Object.assign(globalThis, { process: { env: {} } });
const { Editor } = await import('./Editor');

beforeEach(async () => {
  // A computer's screen: below 640 px the editor opens view-only (usePhoneScreen).
  await page.viewport(1280, 800);
  await Promise.all([clear(postersStore()), clear(assetsStore()), clear(prefsStore())]);
  window.sessionStorage.clear();
});

/** New posters on the plain background: the street map would fetch tiles, and tests never do. */
const plainPoster = () => createPoster({ basemap: PLAIN_BASEMAP });

function renderEditor(options: FixtureProviderOptions & { newPoster?: () => Poster } = {}) {
  const { newPoster = plainPoster, ...data } = options;
  return render(
    <NetworkDataProvider provider={fixtureProvider({ delayMs: 10, ...data })}>
      <Editor newPoster={newPoster} />
    </NetworkDataProvider>,
  );
}

/** A poster with as many systems as it can take, each with a line. */
const fullPoster = (): Poster => {
  const base = plainPoster();
  const networks = Array.from({ length: POSTER_LIMITS.networks }, (_, i) => ({
    source: 'transitland' as const,
    id: `o-9q9-full${i}`,
    name: `Full ${i}`,
    attribution: null,
  }));
  const routes = networks.map((n, i) => ({
    ...fixturePosterRoute(3),
    id: String(500 + i),
    networkId: n.id,
  }));
  return { ...base, networks, routes };
};

type Screen = Awaited<ReturnType<typeof renderEditor>>;

/** Searches a place and picks it from the suggestions. */
async function pickPlace(screen: Screen, text: string, name: RegExp) {
  await screen.getByRole('combobox', { name: 'Find a place' }).fill(text);
  await screen.getByRole('option', { name }).click();
}

/** Adds lines on the open mode tab of the Lines step, and waits until they are on the poster. */
async function addLines(screen: Screen, names: string[]) {
  for (const name of names) {
    // oxlint-disable-next-line no-await-in-loop -- one after the other, like a user
    await screen.getByRole('button', { name: `Add ${name}`, exact: true }).click();
    // oxlint-disable-next-line no-await-in-loop -- part of the same step
    await expect
      .element(screen.getByRole('button', { name: `Add ${name}`, exact: true }))
      .toHaveAttribute('aria-pressed', 'true');
  }
}

beforeEach(() => {
  // The search area and tab last for the page: start each test without them.
  useUiStore.setState({ area: null, linesMode: null, longDistance: false, areaHintDone: false });
});

describe('the editor', () => {
  it('builds a poster from a place, lines, stops, style and stickers, and autosaves it', async () => {
    // No keys: the sample places and the sample network.
    const screen = await renderEditor({ live: false });
    await expect.element(screen.getByRole('heading', { name: 'Where do you ride?' })).toBeVisible();
    expect(poster().basemap.kind).toBe('plain');

    // Place: the server says place search is off; the sample Berlin still comes.
    await screen.getByRole('combobox', { name: 'Find a place' }).fill('Ber');
    await expect
      .element(screen.getByTestId('places-notice'))
      .toMatchTextContent(/Place search is unavailable on this server/);
    const before = poster().view;
    await screen.getByRole('option', { name: /Berlin/ }).click();
    expect(poster().view).not.toEqual(before);
    expect(poster().view.center[0]).toBeCloseTo(13.425, 2);
    const area = screen.getByTestId('area-systems');
    const modes = area.getByRole('list', { name: 'Transit by mode' }).getByRole('listitem');
    await expect.element(modes).toHaveLength(3);
    await expect.element(modes.first()).toMatchTextContent(/Metro\s*TT/);
    await expect.element(modes.nth(1)).toMatchTextContent(/Tram\s*TT/);
    await expect.element(area.getByTestId('area-notice')).toBeVisible();

    // Lines: Metro's "Lines" opens the Metro tab.
    await area.getByRole('button', { name: 'Metro Lines' }).click();
    await expect.element(screen.getByRole('heading', { name: 'Pick your lines' })).toBeVisible();
    await expect
      .element(screen.getByRole('tab', { name: 'Metro' }))
      .toHaveAttribute('aria-selected', 'true');
    await addLines(screen, ['U1', 'U2']);
    await expect.poll(() => poster().routes.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(poster().networks.map((n) => n.id)).toEqual([SAMPLE_NETWORK.id]);
    expect(poster().networks[0]?.attribution).toBe(SAMPLE_NETWORK.attribution);
    // The first system names the poster after the place.
    expect(poster().text.title).toBe('Berlin');
    // U2 has no feed color: it got one from the palette.
    expect(poster().routes[1]?.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(poster().routes[1]?.color).not.toBe(poster().routes[0]?.color);
    // Central is one shared station.
    expect(poster().stops.find((s) => s.name === 'Central')?.routeIds).toEqual(['r1', 'r2']);
    // The picked place stays framed: adding lines does not move the map.
    expect(poster().view.center[0]).toBeCloseTo(13.425, 2);

    // Tabs: arrow keys move to Tram.
    await screen.getByRole('tab', { name: 'Metro' }).click();
    await userEvent.keyboard('{ArrowRight}');
    await expect
      .element(screen.getByRole('tab', { name: 'Tram' }))
      .toHaveAttribute('aria-selected', 'true');
    await expect.element(screen.getByRole('button', { name: 'Add M10' })).toBeVisible();
    await expect.element(screen.getByRole('button', { name: 'Add U1' })).not.toBeInTheDocument();

    // Stops: ends only, then undo it from the keyboard.
    await screen.getByRole('button', { name: /^Step 3:/ }).click();
    await screen
      .getByRole('group', { name: 'Show stops of every route' })
      .getByRole('button', { name: 'Ends' })
      .click();
    const shown = () =>
      poster()
        .stops.filter(isStopShown)
        .map((s) => s.name)
        .toSorted();
    expect(shown()).toEqual(['East Gate', 'North Park', 'South Yard', 'West End']);
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(shown()).toHaveLength(poster().stops.length);
    await userEvent.keyboard('{Control>}{Shift>}z{/Shift}{/Control}');
    expect(shown()).toHaveLength(4);
    // Style: layout and palette.
    await screen.getByRole('button', { name: /^Step 4:/ }).click();
    // The Swiss layout's badge: automatic until the user writes one.
    await expect.element(screen.getByRole('textbox', { name: 'Badge' })).not.toBeInTheDocument();
    await screen.getByRole('radio', { name: 'Swiss' }).click();
    await screen.getByRole('textbox', { name: 'Badge' }).fill('S41');
    expect(poster().text.badgeText).toBe('S41');
    // The layout brought its fonts; a font the user picks then stays.
    expect(poster().fonts).toEqual({ title: 'archivo', body: 'inter' });
    await screen.getByRole('radio', { name: 'Oswald' }).first().click();
    expect(poster().fonts.title).toBe('oswald');
    await screen.getByRole('radio', { name: 'Framed' }).click();
    await screen.getByRole('radio', { name: 'Midnight' }).click();
    expect(poster().layout.id).toBe('framed');
    expect(poster().fonts.title).toBe('oswald');
    await screen.getByRole('button', { name: 'Use them' }).click();
    expect(poster().fonts.title).toBe('playfair-display');
    expect(poster().palette.paper).toBe('#15171c');

    // Stickers: add one, flip it, nudge it.
    await screen.getByRole('button', { name: /^Step 5:/ }).click();
    await screen.getByRole('button', { name: 'Add Heart sticker' }).click();
    expect(useEditorStore.getState().selection?.kind).toBe('sticker');
    await screen.getByRole('switch', { name: 'Flip horizontally' }).click();
    expect(poster().stickers[0]?.flipX).toBe(true);
    expect(poster().stickers[0]?.source).toEqual({ kind: 'builtin', id: 'heart' });
    const x = poster().stickers[0]?.x ?? 0;
    await userEvent.keyboard('{ArrowRight}');
    expect(poster().stickers[0]?.x).toBeGreaterThan(x);
    // The newer stickers are in the panel too.
    await expect
      .element(screen.getByRole('list', { name: 'Built-in stickers' }).getByRole('listitem'))
      .toHaveLength(BUILTIN_STICKERS.length);
    await screen.getByRole('button', { name: 'Add We met here sticker' }).click();
    expect(poster().stickers[1]?.source).toEqual({ kind: 'builtin', id: 'heart-pin' });
    await userEvent.keyboard('{Delete}');
    expect(poster().stickers).toHaveLength(1);

    // Autosave.
    await expect.element(screen.getByTestId('save-status')).toHaveAttribute('data-status', 'saved');
    const saved = await loadPoster(poster().id);
    expect(saved.status === 'found' && saved.poster.stickers).toHaveLength(1);
  });

  it('applies a look in one click, and undo brings the old style back', async () => {
    const screen = await renderEditor();
    await screen.getByRole('button', { name: /^Step 4:/ }).click();
    const looks = screen.getByRole('group', { name: 'Looks' });
    const before = poster();
    // Lines only: a plain background, so no tiles load in the test.
    await looks.getByRole('radio', { name: 'Lines only' }).click();
    expect(poster().basemap).toEqual({ kind: 'plain', color: '#ffffff' });
    expect(poster().palette.paper).toBe('#ffffff');
    expect(poster().fonts).toEqual({ title: 'bebas-neue', body: 'inter' });
    await expect.element(looks.getByRole('radio', { name: 'Lines only' })).toBeChecked();
    // A change to one part ends the look.
    await screen.getByRole('radio', { name: 'Oswald' }).first().click();
    await expect.element(looks.getByRole('radio', { name: 'Lines only' })).not.toBeChecked();
    await userEvent.keyboard('{Control>}z{/Control}');
    await userEvent.keyboard('{Control>}z{/Control}');
    expect(poster().palette).toEqual(before.palette);
    expect(poster().basemap).toEqual(before.basemap);
  });

  it('notes stops hidden for being off the drawn line, and shows them on request', async () => {
    const screen = await renderEditor({ live: false });
    // Lines without a place: the map's area as it is (the sample city).
    await screen.getByRole('button', { name: /^Step 2:/ }).click();
    await addLines(screen, ['U1']);
    await expect.poll(() => poster().routes).toHaveLength(1);
    await screen.getByRole('button', { name: /^Step 3:/ }).click();
    await expect.element(screen.getByTestId('off-line-stops')).not.toBeInTheDocument();

    // Two stops as the data layer marks a branch's stops (offLine), hidden as addRoute hides them.
    useEditorStore.getState().update((p) => {
      const stops = [...p.stops];
      for (const i of [0, 1]) {
        const stop = stops[i];
        if (stop) stops[i] = { ...stop, offLine: true, visible: false };
      }
      return { ...p, stops };
    });
    await expect
      .element(screen.getByTestId('off-line-stops'))
      .toMatchTextContent(/2 stops are off the drawn line and hidden/);
    await screen.getByTestId('off-line-stops').getByRole('button', { name: 'Show' }).click();
    expect(poster().stops.every(isStopShown)).toBe(true);
    await expect.element(screen.getByTestId('off-line-stops')).not.toBeInTheDocument();
  });

  it('suggests places with their credit, moves the map, and lists the area by mode', async () => {
    const screen = await renderEditor();
    const box = screen.getByRole('combobox', { name: 'Find a place' });
    await box.fill('tes');
    const option = screen.getByRole('option', { name: /Testville/ });
    await expect.element(option).toBeVisible();
    await expect.element(option).toMatchTextContent(/City · Testland/);
    // The matched part is bold.
    await expect.element(option.getByText('Tes', { exact: true })).toBeVisible();
    await expect
      .element(screen.getByTestId('places-credit'))
      .toHaveTextContent('Powered by Geoapify · © OpenStreetMap contributors');
    await expect.element(box).toHaveAttribute('aria-expanded', 'true');

    // Keyboard: down, then Enter picks it.
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(option).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{Enter}');
    await expect.element(box).toHaveValue('Testville');
    await expect.element(box).toHaveAttribute('aria-expanded', 'false');
    expect(poster().view.center[0]).toBeCloseTo(TESTVILLE.center[0], 2);
    expect(poster().view.center[1]).toBeCloseTo(TESTVILLE.center[1], 1);
    expect(useUiStore.getState().area?.place?.name).toBe('Testville');

    // The area's systems, by mode; long distance folded.
    const area = screen.getByTestId('area-systems');
    const rows = area.getByRole('list', { name: 'Transit by mode' }).getByRole('listitem');
    await expect.element(rows.first()).toMatchTextContent(/Metro\s*HR · Live Lines/);
    await expect.element(rows.nth(1)).toMatchTextContent(/Rail\s*HR/);
    await expect.element(rows).toHaveLength(2);
    const far = area.getByRole('button', { name: /Long distance: Far Coach/ });
    await far.click();
    await expect.element(far).toHaveAttribute('aria-expanded', 'true');
    await expect.element(rows).toHaveLength(3);
    await expect.element(rows.nth(2)).toMatchTextContent(/Coach\s*Far Coach/);

    // The hint, then "Search this area" once the map moved.
    await expect.element(screen.getByText(/The poster’s map is the search area/)).toBeVisible();
    await expect
      .element(screen.getByRole('button', { name: 'Search this area' }))
      .not.toBeInTheDocument();
    const searched = useUiStore.getState().area?.bbox;
    useEditorStore.getState().update((p) => setView(p, { ...p.view, center: [13.45, 52.52] }));
    const again = screen.getByRole('button', { name: 'Search this area' });
    await expect.element(again).toBeVisible();
    await expect
      .element(screen.getByText(/The poster’s map is the search area/))
      .not.toBeInTheDocument();
    await again.click();
    await expect.element(again).not.toBeInTheDocument();
    expect(useUiStore.getState().area?.bbox).not.toEqual(searched);
    expect(useUiStore.getState().area?.place?.name).toBe('Testville');
  });

  it('filters, adds and removes lines from two systems', async () => {
    const screen = await renderEditor();
    await pickPlace(screen, 'test', /Testville/);
    await screen.getByRole('button', { name: 'Metro Lines' }).click();
    await expect.element(screen.getByText(/Testville, Testland · /)).toBeVisible();

    // Both systems' metro lines, sorted naturally.
    const list = screen.getByRole('list', { name: 'Metro lines' });
    await expect.element(list.getByRole('listitem')).toHaveLength(4);
    const names = () =>
      list
        .getByRole('listitem')
        .elements()
        .map((el) => el.querySelector('span')?.textContent);
    expect(names()).toEqual(['H1', 'L1', 'L2', 'L10']);

    // Filtered in the browser: the number first, then numbers that start with it.
    const find = screen.getByRole('searchbox', { name: 'Find a metro line' });
    await find.fill('L1');
    await expect.element(list.getByRole('listitem')).toHaveLength(2);
    expect(names()).toEqual(['L1', 'L10']);
    await addLines(screen, ['L1']);
    await find.fill('L2');
    await expect.element(list.getByRole('listitem')).toHaveLength(1);
    await screen.getByRole('button', { name: 'Show all 4 metro lines' }).click();
    await expect.element(find).toHaveValue('');
    await expect.element(list.getByRole('listitem')).toHaveLength(4);
    await addLines(screen, ['H1']);

    // Each system is added with its line, with its full credit; the text stays the first one's.
    expect(poster().networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id, SECOND_NETWORK.id]);
    expect(poster().routes.map((r) => r.shortName)).toEqual(['L1', 'H1']);
    expect(poster().text.title).toBe('Testville');
    expect(networkCredit(poster())).toContain('Data: Live Lines open data');
    expect(networkCredit(poster())).toContain('Data: Harbour Rail');
    await expect
      .element(screen.getByRole('heading', { name: /On the poster · 2 lines · 2 systems/ }))
      .toBeVisible();

    // The other tab: the rail line of the second system.
    await screen.getByRole('tab', { name: 'Rail' }).click();
    await expect.element(screen.getByRole('button', { name: 'Add R5' })).toBeVisible();

    // Remove from the tray, and with the "Added" toggle.
    const tray = screen.getByRole('list', { name: 'On the poster' });
    await tray.getByRole('button', { name: 'Remove H1 from the poster' }).click();
    expect(poster().routes.map((r) => r.shortName)).toEqual(['L1']);
    await expect
      .element(screen.getByRole('heading', { name: /On the poster · 1 line · 1 system/ }))
      .toBeVisible();
    // A badge selects its line: its color is in the properties panel.
    await tray.getByRole('button', { name: /L1/ }).first().click();
    expect(useEditorStore.getState().selection).toEqual({ kind: 'route', id: '9001' });
    await screen.getByRole('tab', { name: 'Metro' }).click();
    await screen.getByRole('button', { name: 'Add L1' }).click();
    expect(poster().routes).toEqual([]);
  });

  it('says when a poster has as many systems as it can take', async () => {
    const screen = await renderEditor({ newPoster: fullPoster });
    await screen.getByRole('button', { name: /^Step 2:/ }).click();
    await screen.getByRole('tab', { name: 'Metro' }).click();
    await screen.getByRole('button', { name: 'Add L1' }).click();
    await expect
      .element(screen.getByTestId('lines-problem'))
      .toHaveTextContent('A poster can mix at most 6 systems. Remove the lines of one first.');
    expect(poster().routes).toHaveLength(POSTER_LIMITS.networks);
  });

  it('adds a system by operator name, and goes on to its lines', async () => {
    const screen = await renderEditor();
    await screen.getByRole('button', { name: 'Search by operator name instead' }).click();
    await screen.getByRole('searchbox', { name: 'Search operators' }).fill('live');
    const result = screen.getByTestId('search-results').getByRole('button', { name: /Live Lines/ });
    await expect.element(result).toBeVisible();
    await expect.element(result.getByText('Live')).toBeVisible();
    await result.click();
    // The network is loaded first, for its full credit (search results carry a generic one).
    await expect.element(screen.getByRole('heading', { name: 'Pick your lines' })).toBeVisible();
    expect(poster().networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id]);
    expect(poster().networks[0]?.attribution).toBe(LIVE_NETWORK.attribution);
    await expect
      .element(screen.getByRole('tab', { name: 'Metro' }))
      .toHaveAttribute('aria-selected', 'true');
    await addLines(screen, ['L2']);
    expect(poster().routes.map((r) => r.networkId)).toEqual([LIVE_NETWORK.id]);
  });

  it('says when live data is off, and still offers the sample networks', async () => {
    const screen = await renderEditor({ live: false });
    await screen.getByRole('button', { name: 'Search by operator name instead' }).click();
    await expect
      .element(screen.getByTestId('network-notice'))
      .toMatchTextContent(/only the sample networks are listed/);
    await screen.getByRole('searchbox', { name: 'Search operators' }).fill('test');
    await expect
      .element(screen.getByTestId('search-results').getByRole('button', { name: /Test Transit/ }))
      .toBeVisible();
    await expect.element(screen.getByTestId('network-notice')).toBeVisible();
  });
});
