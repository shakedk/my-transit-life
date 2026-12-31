import { describe, expect, it } from 'vitest';
import { currentNetwork, parsePoster, POSTER_LIMITS, type Poster } from '@/domain/poster';
import { fitPosterView } from '@/poster/fit';
import { tiledBasemap } from '@/map/basemaps';
import { PALETTE_PRESETS } from './palettes';
import {
  applyPalette,
  addNetworkProblem,
  addRoute,
  addRouteProblem,
  addSticker,
  applyRouteColors,
  applyStopPreset,
  deleteSelection,
  fitToRoutes,
  isAutoLabel,
  isFittedView,
  isStopShown,
  manualOffset,
  nudgeSelection,
  placeLabelByHand,
  removeRoute,
  reorderSticker,
  resetLabelPlacement,
  setLabel,
  setLabelText,
  addNetwork,
  addLineSystem,
  framePlace,
  PLACE_FRAME_MAX_ZOOM,
  networkText,
  frameNetwork,
  NETWORK_FRAME_MAX_ZOOM,
  defaultLabelText,
  renameLabel,
  setTitle,
  setBadgeText,
  setFonts,
  setLayoutId,
  applyLayoutFonts,
  hasLayoutFonts,
  setSubtitle,
  setName,
  setStopDot,
  setStopShown,
  setStyle,
  offLineHiddenStops,
  showOffLineStops,
  setView,
  stopsOfRoute,
  updateSticker,
} from './actions';
import {
  fixturePosterRoute,
  fixturePosterStops,
  LIVE_NETWORK,
  SAMPLE_NETWORK,
  testPoster,
} from './testing/fixtures';

/** A route of LIVE_NETWORK (or of `networkId`), shaped like fixture route 3. */
const liveRoute = (id: string, networkId = LIVE_NETWORK.id) => ({
  ...fixturePosterRoute(3),
  id,
  networkId,
});

function withRoutes(...indexes: number[]): Poster {
  let poster = addNetwork(testPoster(), SAMPLE_NETWORK);
  for (const i of indexes) poster = addRoute(poster, fixturePosterRoute(i), fixturePosterStops(i));
  return poster;
}

const expectValid = (poster: Poster) => {
  const result = parsePoster(poster);
  expect(result.ok ? 'ok' : result.error).toBe('ok');
};

const shownNames = (p: Poster) =>
  p.stops
    .filter(isStopShown)
    .map((s) => s.name)
    .toSorted();

const order = (p: Poster) => p.stickers.map((s) => s.id).join('');

const sticker = (id: string) => ({
  id,
  source: { kind: 'builtin' as const, id: 'star' },
  x: 0.5,
  y: 0.5,
  size: 0.1,
  rotation: 0,
});

describe('network', () => {
  it('fills an empty title and keeps routes when the network is the same', () => {
    const poster = withRoutes(0);
    expect(poster.text.title).toBe('Testville');
    expect(poster.text.subtitle).toBe('Test Transit');
    expect(poster.name).toBe('Test Transit');
    expect(addNetwork(poster, SAMPLE_NETWORK).routes).toHaveLength(1);
  });

  it('adds another network and keeps the routes and stops of the first', () => {
    const before = withRoutes(0, 1);
    const poster = addNetwork(before, LIVE_NETWORK);
    expect(poster.networks.map((n) => n.id)).toEqual([SAMPLE_NETWORK.id, LIVE_NETWORK.id]);
    expect(currentNetwork(poster)?.id).toBe(LIVE_NETWORK.id);
    expect(poster.routes).toBe(before.routes);
    expect(poster.stops).toBe(before.stops);
    const mixed = addRoute(poster, liveRoute('live-1'), []);
    expect(mixed.routes.map((r) => r.networkId)).toEqual([
      SAMPLE_NETWORK.id,
      SAMPLE_NETWORK.id,
      LIVE_NETWORK.id,
    ]);
    expectValid(mixed);
  });

  it('drops a picked network that got no routes when another one is picked', () => {
    const empty = addNetwork(testPoster(), SAMPLE_NETWORK);
    const poster = addNetwork(empty, LIVE_NETWORK);
    expect(poster.networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id]);
    expectValid(poster);
  });

  it('moves a network picked again to the end, with its fresh credit', () => {
    const both = addRoute(addNetwork(withRoutes(0), LIVE_NETWORK), liveRoute('live-1'), []);
    const again = addNetwork(both, { ...SAMPLE_NETWORK, attribution: 'New credit.' });
    expect(again.networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id, SAMPLE_NETWORK.id]);
    expect(again.networks[1]?.attribution).toBe('New credit.');
    expect(again.routes).toBe(both.routes);
    expect(addNetworkProblem(again, SAMPLE_NETWORK)).toBeNull();
  });

  it(`refuses a network past ${POSTER_LIMITS.networks}, but not one already there`, () => {
    let poster = testPoster();
    for (let i = 0; i < POSTER_LIMITS.networks; i++) {
      const network = { ...LIVE_NETWORK, id: `o-9q9-net${i}`, name: `Net ${i}` };
      poster = addRoute(addNetwork(poster, network), liveRoute(`r-${i}`, network.id), []);
    }
    expect(poster.networks).toHaveLength(POSTER_LIMITS.networks);
    expectValid(poster);
    expect(addNetworkProblem(poster, LIVE_NETWORK)).toMatch(/at most 6 systems/);
    expect(addNetwork(poster, LIVE_NETWORK)).toBe(poster);
    const first = { ...LIVE_NETWORK, id: 'o-9q9-net0', name: 'Net 0' };
    expect(addNetworkProblem(poster, first)).toBeNull();
    expect(currentNetwork(addNetwork(poster, first))?.id).toBe(first.id);
  });

  it('refuses a route whose network is not on the poster', () => {
    expect(addRouteProblem(withRoutes(0), liveRoute('live-1'), [])).toMatch(/Pick the network/);
    expect(addRoute(testPoster(), fixturePosterRoute(0), fixturePosterStops(0)).routes).toEqual([]);
  });

  it('removes a network with its last route, but never the current one', () => {
    const mixed = addRoute(addNetwork(withRoutes(0, 1), LIVE_NETWORK), liveRoute('live-1'), []);
    // The live network is the current one: it stays without routes, so more can be added.
    const noLive = removeRoute(mixed, 'live-1');
    expect(noLive.networks.map((n) => n.id)).toEqual([SAMPLE_NETWORK.id, LIVE_NETWORK.id]);
    expectValid(noLive);
    // The sample network goes with its last route; one route left keeps it.
    const oneSample = removeRoute(mixed, 'r1');
    expect(oneSample.networks).toHaveLength(2);
    const noSample = removeRoute(oneSample, 'r2');
    expect(noSample.networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id]);
    expect(noSample.routes.map((r) => r.id)).toEqual(['live-1']);
    expectValid(noSample);
    // The only network stays when its last route goes (as before several networks).
    const single = removeRoute(removeRoute(withRoutes(0, 1), 'r1'), 'r2');
    expect(single.networks.map((n) => n.id)).toEqual([SAMPLE_NETWORK.id]);
    // Delete on a selected route uses the same rule.
    expect(deleteSelection(oneSample, { kind: 'route', id: 'r2' })).toEqual(noSample);
  });

  it('moves text the old network gave to the new one, and keeps text the user wrote', () => {
    const first = addNetwork(testPoster(), SAMPLE_NETWORK);
    expect(networkText(SAMPLE_NETWORK)).toEqual({
      title: 'Testville',
      subtitle: 'Test Transit',
      name: 'Test Transit',
    });
    // Still the old network's text: all of it follows the new network.
    const switched = addNetwork(first, LIVE_NETWORK, SAMPLE_NETWORK);
    expect(switched.text).toEqual({ title: 'Elsewhere', subtitle: 'Live Lines' });
    expect(switched.name).toBe('Live Lines');
    // Without the old network's summary, its name still marks the subtitle and name as its own.
    const unknown = addNetwork(first, LIVE_NETWORK);
    expect(unknown.text.subtitle).toBe('Live Lines');
    expect(unknown.name).toBe('Live Lines');
    // Edited text stays; an emptied field is filled.
    const edited = setTitle(setSubtitle(setName(first, 'For Ana'), ''), 'My lines');
    const kept = addNetwork(edited, LIVE_NETWORK, SAMPLE_NETWORK);
    expect(kept.text).toEqual({ title: 'My lines', subtitle: 'Live Lines' });
    expect(kept.name).toBe('For Ana');
  });

  it('frames a picked network on its places, but never a poster with routes', () => {
    const blank = addNetwork(testPoster(), LIVE_NETWORK);
    const places: [number, number][] = [
      [-74.01, 40.7],
      [-73.95, 40.8],
    ];
    const framed = frameNetwork(blank, places);
    expect(framed.view.center[0]).toBeCloseTo(-73.98, 1);
    expect(framed.view.center[1]).toBeCloseTo(40.75, 1);
    expect(framed.view.zoom).toBeLessThanOrEqual(NETWORK_FRAME_MAX_ZOOM);
    expect(framed.stops).toEqual([]);
    expectValid(framed);
    expect(frameNetwork(blank, [])).toBe(blank);
    const withRoute = withRoutes(0);
    expect(frameNetwork(withRoute, places)).toBe(withRoute);
  });
});

describe('routes', () => {
  it('adds a route with its stops and frames the map on the first one', () => {
    const blank = addNetwork(testPoster(), SAMPLE_NETWORK);
    const poster = addRoute(blank, fixturePosterRoute(0), fixturePosterStops(0));
    expect(poster.routes.map((r) => r.id)).toEqual(['r1']);
    expect(poster.stops).toHaveLength(5);
    // Framed by the renderer's fit (the layout's map box, room for labels on the right).
    expect(poster.view).toEqual(fitPosterView(poster));
    expect(poster.view.center[0]).toBeCloseTo(13.4, 1);
    expect(poster.view.center[1]).toBeCloseTo(52.5, 2);
    expect(poster.view.zoom).toBeGreaterThan(9);
    expect(isFittedView(poster)).toBe(true);
    expectValid(poster);
  });

  it('fits the map to all routes or to some, and knows when the view was moved', () => {
    const poster = withRoutes(0, 1, 2);
    const all = fitToRoutes(poster);
    expect(isFittedView(all)).toBe(true);
    const one = fitToRoutes(poster, ['r2']);
    expect(one.view.zoom).toBeGreaterThanOrEqual(all.view.zoom);
    const panned = setView(all, { ...all.view, center: [all.view.center[0] + 0.05, 52.5] });
    expect(isFittedView(panned)).toBe(false);
    const zoomed = setView(all, { ...all.view, zoom: all.view.zoom + 0.5 });
    expect(isFittedView(zoomed)).toBe(false);
    expect(fitToRoutes(testPoster())).toEqual(testPoster());
    expect(isFittedView(testPoster())).toBe(true);
  });

  it('shares interchange stations between routes instead of copying them', () => {
    const poster = withRoutes(0, 1, 2);
    expect(poster.stops.filter((s) => s.name === 'Central')).toHaveLength(1);
    expect(poster.stops.find((s) => s.name === 'Central')?.routeIds).toEqual(['r1', 'r2']);
    expect(poster.stops.find((s) => s.name === 'Harbour')?.routeIds).toEqual(['r1', 'r3']);
    expect(poster.stops).toHaveLength(5 + 4 + 2);
    expectValid(poster);
  });

  it('refuses a route twice, or past the route cap', () => {
    const poster = withRoutes(0);
    expect(addRouteProblem(poster, fixturePosterRoute(0), [])).toMatch(/already/);
    expect(addRoute(poster, fixturePosterRoute(0), fixturePosterStops(0))).toBe(poster);
    const full: Poster = {
      ...poster,
      routes: Array.from({ length: POSTER_LIMITS.routes }, (_, i) => ({
        ...fixturePosterRoute(3),
        id: `full-${i}`,
      })),
    };
    expect(addRouteProblem(full, fixturePosterRoute(1), [])).toMatch(/at most 30/);
  });

  it('removes a route and the stops only it served', () => {
    const poster = removeRoute(withRoutes(0, 1), 'r1');
    expect(poster.routes.map((r) => r.id)).toEqual(['r2']);
    expect(poster.stops.map((s) => s.name).toSorted()).toEqual(
      ['Central', 'Museum', 'North Park', 'Old Town', 'South Yard'].toSorted(),
    );
    expect(poster.stops.find((s) => s.name === 'Central')?.routeIds).toEqual(['r2']);
    expect(removeRoute(poster, 'unknown')).toBe(poster);
  });

  it('orders a route’s stops along it, whatever order they came in', () => {
    const names = stopsOfRoute(withRoutes(0), 'r1').map((s) => s.name);
    expect(names).toEqual(['West End', 'Market', 'Central', 'Harbour', 'East Gate']);
  });

  it('recolors routes from a color set, cycling', () => {
    const poster = applyRouteColors(withRoutes(0, 1, 2), ['#111111', '#222222']);
    expect(poster.routes.map((r) => r.color)).toEqual(['#111111', '#222222', '#111111']);
  });
});

/** A one-route poster whose stops are called `names`. */
const named = (names: string[]): Poster => {
  const poster = withRoutes(0);
  const stops = poster.stops.map((stop, i) => ({
    ...stop,
    name: names[i] ?? stop.name,
    label: { ...stop.label, text: names[i] ?? stop.name },
  }));
  return { ...poster, stops };
};

describe('labels', () => {
  it('knows a label’s default: the name without the suffix its route repeats', () => {
    const poster = named(['Alpha (Berlin)', 'Beta (Berlin)', 'Gamma (Berlin)', 'Delta (Berlin)']);
    const id = poster.stops[1]!.id;
    expect(defaultLabelText(poster, id)).toBe('Beta');
    expect(defaultLabelText(poster, 'missing')).toBe('');
  });

  it('renames a label, and an empty name brings back the default', () => {
    const poster = named(['Alpha (Berlin)', 'Beta (Berlin)', 'Gamma (Berlin)', 'Delta (Berlin)']);
    const id = poster.stops[0]!.id;
    const renamed = renameLabel(poster, id, 'Home');
    expect(renamed.stops[0]?.label.text).toBe('Home');
    expect(renameLabel(renamed, id, '   ').stops[0]?.label.text).toBe('Alpha');
    expect(renameLabel(renamed, id, 'Home')).toBe(renamed);
  });
});

describe('stops', () => {
  it('hides a stop (dot and label) and shows it again as it was', () => {
    const poster = withRoutes(0);
    const id = poster.stops[0]?.id ?? '';
    const ring = { shape: 'ring' as const, size: 14, fill: null, stroke: '#ff0000' as const };
    const styled = setLabel(setStopDot(poster, id, ring), id, { visible: false });
    const hidden = setStopShown(styled, id, false);
    const stop = hidden.stops[0];
    expect(stop && isStopShown(stop)).toBe(false);
    expect(stop?.visible).toBe(false);
    // Its own dot and label stay as they were, ready to come back.
    expect(stop?.dot).toEqual(ring);
    expect(stop?.label.visible).toBe(false);
    expectValid(hidden);
    const shown = setStopShown(hidden, id, true).stops[0];
    expect(shown?.visible).toBe(true);
    expect(shown?.dot).toEqual(ring);
    expect(shown?.label.visible).toBe(false);
    // Hiding a hidden stop changes nothing.
    expect(setStopShown(hidden, id, false).stops[0]).toBe(stop);
  });

  it('hides new stops off the drawn line, and shows them on request', () => {
    const stops = fixturePosterStops(0);
    const branch = stops[1];
    if (!branch) throw new Error('no second stop');
    stops[1] = { ...branch, offLine: true };
    const poster = addRoute(addNetwork(testPoster(), SAMPLE_NETWORK), fixturePosterRoute(0), stops);
    const off = poster.stops.find((s) => s.id === stops[1]?.id);
    expect(off && isStopShown(off)).toBe(false);
    expect(poster.stops.filter(isStopShown)).toHaveLength(stops.length - 1);
    // Hidden stops still count toward the cap.
    expect(poster.stops).toHaveLength(stops.length);
    expect(offLineHiddenStops(poster).map((s) => s.id)).toEqual([stops[1]?.id]);
    expectValid(poster);

    const shown = showOffLineStops(poster);
    expect(shown.stops.every(isStopShown)).toBe(true);
    expect(offLineHiddenStops(shown)).toEqual([]);
    expect(showOffLineStops(shown)).toBe(shown);
    // The data layer's way: the ids of the stops off the line, beside the stops.
    const byIds = addRoute(
      addNetwork(testPoster(), SAMPLE_NETWORK),
      fixturePosterRoute(0),
      fixturePosterStops(0),
      [stops[2]?.id ?? ''],
    );
    expect(offLineHiddenStops(byIds).map((s) => s.id)).toEqual([stops[2]?.id]);
    expectValid(byIds);
    // A stop the user hid is not "off the line": Show leaves it hidden.
    const userHidden = setStopShown(poster, stops[0]?.id ?? '', false);
    expect(showOffLineStops(userHidden).stops.filter((s) => !isStopShown(s))).toHaveLength(1);
  });

  it('applies bulk presets per route and to every route', () => {
    const poster = withRoutes(0, 1, 2);

    const ends = applyStopPreset(poster, 'ends', 'r1');
    // Only r1's stops change: its ends stay, its middle goes; other routes keep theirs.
    expect(shownNames(ends)).not.toContain('Market');
    expect(shownNames(ends)).toContain('West End');
    expect(shownNames(ends)).toContain('Museum');

    expect(shownNames(applyStopPreset(poster, 'interchanges'))).toEqual(['Central', 'Harbour']);
    expect(shownNames(applyStopPreset(poster, 'none'))).toEqual([]);
    const all = applyStopPreset(applyStopPreset(poster, 'none'), 'all');
    expect(shownNames(all)).toHaveLength(poster.stops.length);
    // A preset that changes nothing returns the same poster (no undo step).
    expect(applyStopPreset(poster, 'all')).toBe(poster);
  });

  it('renames a label and caps its length', () => {
    const poster = withRoutes(0);
    const id = poster.stops[0]?.id ?? '';
    const renamed = setLabelText(poster, id, 'x'.repeat(500));
    expect(renamed.stops[0]?.label.text).toHaveLength(POSTER_LIMITS.label);
    expectValid(renamed);
  });
});

describe('stickers', () => {
  it('adds stickers, clamps their numbers and caps their count', () => {
    let poster = addSticker(testPoster(), { ...sticker('a'), x: -3, size: 99, rotation: 720 });
    expect(poster.stickers[0]).toMatchObject({ x: 0, size: 2, rotation: 360 });
    expectValid(poster);
    for (let i = 0; i < POSTER_LIMITS.stickers + 5; i++)
      poster = addSticker(poster, sticker(`s${i}`));
    expect(poster.stickers).toHaveLength(POSTER_LIMITS.stickers);
  });

  it('reorders the stack', () => {
    let poster = testPoster();
    for (const id of ['a', 'b', 'c']) poster = addSticker(poster, sticker(id));
    expect(order(reorderSticker(poster, 'a', 'front'))).toBe('bca');
    expect(order(reorderSticker(poster, 'c', 'back'))).toBe('cab');
    expect(order(reorderSticker(poster, 'a', 'forward'))).toBe('bac');
    expect(order(reorderSticker(poster, 'b', 'backward'))).toBe('bac');
    expect(reorderSticker(poster, 'c', 'front')).toBe(poster);
  });

  it('updates and keeps values in range', () => {
    const poster = updateSticker(addSticker(testPoster(), sticker('a')), 'a', { y: 4 });
    expect(poster.stickers[0]?.y).toBe(1);
  });
});

describe('keyboard actions on the selection', () => {
  it('nudges a sticker, a label and a stop', () => {
    let poster = addSticker(withRoutes(0), sticker('a'));
    poster = nudgeSelection(poster, { kind: 'sticker', id: 'a' }, 10, 0);
    expect(poster.stickers[0]?.x).toBeCloseTo(0.51, 5);

    // An automatic label starts where the map drew it, else right of its dot.
    const stop = poster.stops[0]!;
    expect(isAutoLabel(stop.label)).toBe(true);
    const spots = new Map([
      [stop.id, { offset: [-30, 4] as [number, number], anchor: 'end' as const }],
    ]);
    const fromSpot = nudgeSelection(poster, { kind: 'label', id: stop.id }, 0, -5, spots);
    expect(fromSpot.stops[0]?.label).toMatchObject({ offset: [-30, -1], anchor: 'end' });
    const moved = nudgeSelection(poster, { kind: 'label', id: stop.id }, 0, -5);
    const right = poster.style.dot.size / 2 + 6;
    expect(moved.stops[0]?.label).toMatchObject({ offset: [right, -5], anchor: 'start' });
    // A hand-placed label moves by the nudge, and never lands on [0, 0] ("automatic").
    const again = nudgeSelection(moved, { kind: 'label', id: stop.id }, 2, 0);
    expect(again.stops[0]?.label.offset).toEqual([right + 2, -5]);
    const home = setLabel(moved, stop.id, { offset: [0, 2] });
    expect(
      nudgeSelection(home, { kind: 'label', id: stop.id }, 0, -2).stops[0]?.label.offset,
    ).toEqual([0.1, 0]);

    const east = nudgeSelection(poster, { kind: 'stop', id: stop.id }, 10, 0).stops[0]!;
    expect(east.position[0]).toBeGreaterThan(stop.position[0]);
    expect(east.position[1]).toBeCloseTo(stop.position[1], 6);

    expect(nudgeSelection(poster, null, 1, 1)).toBe(poster);
  });

  it('turns a label hand-placed where it is drawn, and back to automatic', () => {
    const poster = withRoutes(0);
    const id = poster.stops[0]!.id;
    const byHand = placeLabelByHand(poster, id, { offset: [0, 0], anchor: 'middle' });
    // [0, 0] would mean automatic: a hand-placed label sits a hair off it.
    expect(byHand.stops[0]?.label).toMatchObject({ offset: [0.1, 0], anchor: 'middle' });
    expect(placeLabelByHand(byHand, id)).toBe(byHand);
    expect(resetLabelPlacement(byHand, id).stops[0]?.label.offset).toEqual([0, 0]);
    expect(manualOffset(0, 0)).toEqual([0.1, 0]);
    expect(manualOffset(3, 0)).toEqual([3, 0]);
  });

  it('delete removes stickers and routes, hides stops and labels', () => {
    let poster = addSticker(withRoutes(0, 1), sticker('a'));
    poster = deleteSelection(poster, { kind: 'sticker', id: 'a' });
    expect(poster.stickers).toEqual([]);
    const stopId = poster.stops[0]?.id ?? '';
    expect(deleteSelection(poster, { kind: 'label', id: stopId }).stops[0]?.label.visible).toBe(
      false,
    );
    const hidden = deleteSelection(poster, { kind: 'stop', id: stopId }).stops[0];
    expect(hidden && isStopShown(hidden)).toBe(false);
    expect(deleteSelection(poster, { kind: 'route', id: 'r2' }).routes).toHaveLength(1);
  });
});

describe('style', () => {
  it('clamps line and label sizes into the schema’s ranges', () => {
    const poster = setStyle(testPoster(), { lineWidth: 999, lineGap: -4, labelSize: 1 });
    expect(poster.style).toMatchObject({ lineWidth: 60, lineGap: 0, labelSize: 4 });
    expectValid(poster);
  });

  it('brings a layout’s fonts with it until the user picks a font', () => {
    const poster = testPoster();
    expect(poster.fontsChosenByUser).toBe(false);
    const swiss = setLayoutId(poster, 'swiss');
    expect(swiss.fonts).toEqual({ title: 'archivo', body: 'inter' });
    expect(setLayoutId(swiss, 'framed').fonts.title).toBe('playfair-display');
    expect(hasLayoutFonts(swiss)).toBe(true);

    // The user's pick sticks through layout changes.
    const picked = setFonts(swiss, { title: 'oswald' });
    expect(picked.fontsChosenByUser).toBe(true);
    expect(hasLayoutFonts(picked)).toBe(false);
    const framed = setLayoutId(picked, 'framed');
    expect(framed.layout.id).toBe('framed');
    expect(framed.fonts).toEqual({ title: 'oswald', body: 'inter' });
    expectValid(framed);

    // "Use them" goes back to the layout's fonts, and later layouts bring theirs again.
    const reset = applyLayoutFonts(framed);
    expect(reset.fonts.title).toBe('playfair-display');
    expect(reset.fontsChosenByUser).toBe(false);
    expect(setLayoutId(reset, 'classic').fonts).toEqual({ title: 'bebas-neue', body: 'inter' });
  });

  it('sets the badge text, caps it, and removes it when blank (automatic again)', () => {
    const own = setBadgeText(testPoster(), 'S41');
    expect(own.text.badgeText).toBe('S41');
    const long = setBadgeText(own, 'Ringbahn S41 S42');
    expect(long.text.badgeText).toHaveLength(POSTER_LIMITS.badge);
    expectValid(long);
    const cleared = setBadgeText(long, '  ');
    expect('badgeText' in cleared.text).toBe(false);
    expect(cleared.text.title).toBe(long.text.title);
    expectValid(cleared);
  });
});

describe('view', () => {
  it('ignores a view equal to the current one (a map reporting where it is)', () => {
    const poster = testPoster();
    expect(setView(poster, { ...poster.view })).toBe(poster);
    const moved = setView(poster, { ...poster.view, zoom: poster.view.zoom + 1 });
    expect(moved.view.zoom).toBe(poster.view.zoom + 1);
    expect(setView(poster, { center: [500, -500], zoom: 99, bearing: 720 }).view).toEqual({
      center: [180, -90],
      zoom: 22,
      bearing: 180,
    });
  });
});

describe('the Place and Lines steps', () => {
  const SECOND = { ...LIVE_NETWORK, id: 'o-9q9-second', name: 'Second Rail', place: 'Elsewhere' };

  it('frames a picked place: its extent, or its center with a span for its kind', () => {
    const poster = testPoster();
    const place = {
      name: 'Kreuzberg',
      detail: 'Neighbourhood · Berlin, Germany',
      kind: 'neighbourhood' as const,
      center: [13.4, 52.497] as [number, number],
      bbox: [13.36, 52.48, 13.45, 52.51] as [number, number, number, number],
    };
    const framed = framePlace(poster, place);
    expect(framed.view.center[0]).toBeCloseTo(13.405, 3);
    expect(framed.view.center[1]).toBeCloseTo(52.495, 2);
    expect(framed.view.zoom).toBeGreaterThan(poster.view.zoom);
    const city = framePlace(poster, { ...place, kind: 'city', bbox: null });
    const hood = framePlace(poster, { ...place, bbox: null });
    expect(city.view.center[0]).toBeCloseTo(13.4, 5);
    expect(city.view.center[1]).toBeCloseTo(52.497, 3);
    // A neighbourhood shows less than a city.
    expect(hood.view.zoom).toBeGreaterThan(city.view.zoom);
    expect(framePlace(poster, { ...place, bbox: [13.4, 52.5, 13.4, 52.5] }).view.zoom).toBe(
      PLACE_FRAME_MAX_ZOOM,
    );
  });

  it('adds a line system; only the first one names the poster, after the place', () => {
    const first = addLineSystem(testPoster(), LIVE_NETWORK, 'Kreuzberg');
    expect(first.networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id]);
    expect(first.text.title).toBe('Kreuzberg');
    expect(first.name).toBe('Kreuzberg');
    expect(first.text.subtitle).toBe('Live Lines');
    // Without a place: as addNetwork.
    expect(addLineSystem(testPoster(), LIVE_NETWORK).text.title).toBe('Elsewhere');

    // The second system, once the first has a line: the text stays.
    const withLine = addRoute(first, liveRoute('101'), []);
    const second = addLineSystem(withLine, SECOND, 'Somewhere else');
    expect(second.networks.map((n) => n.id)).toEqual([LIVE_NETWORK.id, SECOND.id]);
    expect(second.text).toEqual(withLine.text);
    expect(second.name).toBe('Kreuzberg');
    // Already there: nothing changes.
    expect(addLineSystem(second, SECOND)).toBe(second);
  });

  it('keeps text the user wrote, and refuses a seventh system', () => {
    const own = addLineSystem(setTitle(testPoster(), 'Our trip'), LIVE_NETWORK, 'Kreuzberg');
    expect(own.text.title).toBe('Our trip');

    let poster = testPoster();
    for (let i = 0; i < POSTER_LIMITS.networks; i += 1) {
      const network = { ...LIVE_NETWORK, id: `o-9q9-net${i}`, name: `Net ${i}` };
      poster = addLineSystem(poster, network);
      poster = addRoute(poster, liveRoute(String(200 + i), network.id), []);
    }
    const seventh = { ...LIVE_NETWORK, id: 'o-9q9-seventh' };
    expect(addLineSystem(poster, seventh)).toBe(poster);
    expect(addNetworkProblem(poster, seventh)).toMatch(/at most 6 systems/);
  });
});

const withBasemap = (basemap: Poster['basemap']): Poster => ({ ...testPoster(), basemap });

describe('applyPalette', () => {
  const midnight = PALETTE_PRESETS.find((p) => p.id === 'midnight');
  if (!midnight) throw new Error('no Midnight preset');

  it("gives a plain background the palette's map color", () => {
    const next = applyPalette(
      withBasemap({ kind: 'plain', color: '#ffffff' }),
      midnight.palette,
      midnight.mapColor,
    );
    expect(next.basemap).toEqual({ kind: 'plain', color: midnight.mapColor });
  });

  it('keeps our map style and takes its land color from the new palette', () => {
    const next = applyPalette(
      withBasemap(tiledBasemap('tinted')),
      midnight.palette,
      midnight.mapColor,
    );
    expect(next.basemap).toMatchObject({ style: 'tinted', fallbackColor: midnight.palette.paper });
    const noir = applyPalette(
      withBasemap(tiledBasemap('noir')),
      midnight.palette,
      midnight.mapColor,
    );
    expect(noir.basemap).toEqual(tiledBasemap('noir'));
  });

  it("keeps OpenFreeMap's styles and shows the palette's map color while tiles load", () => {
    const next = applyPalette(
      withBasemap(tiledBasemap('positron')),
      midnight.palette,
      midnight.mapColor,
    );
    expect(next.basemap).toMatchObject({ style: 'positron', fallbackColor: midnight.mapColor });
  });
});
