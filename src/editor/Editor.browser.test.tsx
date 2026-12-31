// Runs in real Chromium: the whole editor on the data layer's real provider over fixture data
// (src/editor/testing/fixtures.ts: a sample network and a fake /api for a live one), so the
// network, routes and stops steps run as in the app: debounced search, the live-data notice, the
// network's full credit, adding routes (geometry + stops), type chips, stop presets, undo from the
// keyboard, style, stickers with flip, and autosave to IndexedDB.
import { clear } from 'idb-keyval';
import { beforeEach, describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-react';
import { createPoster, PLAIN_BASEMAP } from '@/domain/poster';
import { isStopShown } from './actions';
import { NetworkDataProvider } from './data/network-data';
import { assetsStore, postersStore, prefsStore } from './persistence/db';
import { loadPoster } from './persistence/posters';
import { BUILTIN_STICKERS } from './stickers/builtin';
import { useEditorStore } from './store';
import {
  fixtureProvider,
  LIVE_NETWORK,
  SAMPLE_NETWORK,
  type FixtureProviderOptions,
} from './testing/fixtures';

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

function renderEditor(options: FixtureProviderOptions = {}) {
  return render(
    <NetworkDataProvider provider={fixtureProvider({ delayMs: 10, ...options })}>
      <Editor newPoster={plainPoster} />
    </NetworkDataProvider>,
  );
}

describe('the editor', () => {
  it('builds a poster from a network, routes, stops, style and stickers, and autosaves it', async () => {
    const screen = await renderEditor();
    await expect.element(screen.getByRole('heading', { name: 'Choose a network' })).toBeVisible();
    expect(poster().basemap.kind).toBe('plain');

    // Network: the sample list, with its badge.
    const samples = screen.getByTestId('sample-networks');
    await samples.getByRole('button', { name: /Test Transit/ }).click();
    await expect.element(screen.getByRole('heading', { name: 'Pick routes' })).toBeVisible();
    expect(poster().networks.map((n) => n.id)).toEqual([SAMPLE_NETWORK.id]);
    expect(poster().networks[0]?.attribution).toBe(SAMPLE_NETWORK.attribution);
    expect(poster().text.title).toBe('Testville');
    expect(poster().name).toBe('Test Transit');

    // Routes: tick two; they load their shapes and stops.
    await screen.getByRole('checkbox', { name: /U1/ }).click();
    await screen.getByRole('checkbox', { name: /U2/ }).click();
    await expect.poll(() => poster().routes.map((r) => r.id)).toEqual(['r1', 'r2']);
    // U2 has no feed color: it got one from the palette.
    expect(poster().routes[1]?.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(poster().routes[1]?.color).not.toBe(poster().routes[0]?.color);
    // Central is one shared station.
    expect(poster().stops.find((s) => s.name === 'Central')?.routeIds).toEqual(['r1', 'r2']);

    // Type chips filter the list.
    await screen.getByRole('button', { name: /^Tram/ }).click();
    await expect.element(screen.getByRole('checkbox', { name: /M10/ })).toBeVisible();
    await expect.element(screen.getByRole('checkbox', { name: /U1/ })).not.toBeInTheDocument();
    await screen.getByRole('button', { name: /^Tram/ }).click();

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

  it('notes stops hidden for being off the drawn line, and shows them on request', async () => {
    const screen = await renderEditor();
    await screen
      .getByTestId('sample-networks')
      .getByRole('button', { name: /Test Transit/ })
      .click();
    await screen.getByRole('checkbox', { name: /U1/ }).click();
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

  it('searches networks after the typing stops, and adds a second network', async () => {
    const screen = await renderEditor();
    await screen
      .getByTestId('sample-networks')
      .getByRole('button', { name: /Test Transit/ })
      .click();
    await screen.getByRole('checkbox', { name: /U1/ }).click();
    await expect.poll(() => poster().routes).toHaveLength(1);

    await screen.getByRole('button', { name: /^Step 1:/ }).click();
    await screen.getByRole('searchbox', { name: 'Search networks' }).fill('live');
    const result = screen.getByTestId('search-results').getByRole('button', { name: /Live Lines/ });
    await expect.element(result).toBeVisible();
    await expect.element(result.getByText('Live')).toBeVisible();

    await result.click();
    // The network is loaded first, for its full credit (search results carry a generic one).
    await expect
      .poll(() => poster().networks.map((n) => n.id))
      .toEqual([SAMPLE_NETWORK.id, LIVE_NETWORK.id]);
    expect(poster().networks[1]?.attribution).toBe(LIVE_NETWORK.attribution);
    // The first network's route stays on the poster.
    expect(poster().routes.map((r) => r.networkId)).toEqual([SAMPLE_NETWORK.id]);
    await screen.getByRole('button', { name: /^Step 1:/ }).click();
    await expect
      .element(screen.getByTestId('other-networks'))
      .toMatchTextContent(/Also on this poster: Test Transit/);
  });

  it('says when live data is off, and still offers the sample networks', async () => {
    const screen = await renderEditor({ live: false });
    await expect
      .element(screen.getByTestId('network-notice'))
      .toMatchTextContent(/only the sample networks are listed/);
    await screen.getByRole('searchbox', { name: 'Search networks' }).fill('test');
    await expect
      .element(screen.getByTestId('search-results').getByRole('button', { name: /Test Transit/ }))
      .toBeVisible();
    await expect.element(screen.getByTestId('network-notice')).toBeVisible();
  });
});
