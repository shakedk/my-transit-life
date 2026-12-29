import { describe, expect, it } from 'vitest';
import type { Poster, PosterRoute, PosterStop } from '@/domain/poster';
import { project } from '@/map/view';
import {
  coveredEdges,
  estimateLabelWidth,
  fitMargin,
  fitPosterView,
  labelDecorations,
  mapBox,
  suggestOrientation,
} from './fit';
import { samplePoster } from './dev/samples';
import { TINY_ROUTES, tinyPoster } from './test-poster';

/** Where a point lands in the map box (poster units at a 1,000-px poster) for a view. */
function onMap(
  p: readonly [number, number],
  view: { center: [number, number]; zoom: number },
  box: { width: number; height: number },
): [number, number] {
  const scale = 2 ** view.zoom;
  const c = project(view.center);
  let q = project([p[0], p[1]]);
  // The short way round the antimeridian.
  if (q[0] - c[0] > 256) q = [q[0] - 512, q[1]];
  if (c[0] - q[0] > 256) q = [q[0] + 512, q[1]];
  return [(q[0] - c[0]) * scale + box.width / 2, (q[1] - c[1]) * scale + box.height / 2];
}

/** Every route point of the poster, as the fit sees them (the drawn part). */
function routePoints(poster: Poster): [number, number][] {
  return poster.routes.flatMap((r) => r.geometry.coordinates[0] ?? []);
}

function line(id: string, coordinates: [number, number][]): PosterRoute {
  return {
    id,
    networkId: 'o-u33d-test',
    onestopId: null,
    shortName: id,
    name: '',
    mode: 'bus',
    color: '#123456',
    geometry: { type: 'MultiLineString', coordinates: [coordinates] },
  };
}

function stopAt(id: string, position: [number, number], routeIds: string[], text = ''): PosterStop {
  return {
    id,
    name: text || id,
    position,
    routeIds,
    dot: null,
    label: { text, visible: text.length > 0, offset: [0, 0], anchor: 'start' },
  };
}

/** One route with a labelled stop at each end, labels `size` units. */
function endsLabelled(route: PosterRoute, text: string, size = 18): Poster {
  const poster = tinyPoster({
    routes: [route],
    stops: [
      stopAt('a', route.geometry.coordinates[0]?.[0] ?? [0, 0], [route.id], text),
      stopAt('b', route.geometry.coordinates[0]?.at(-1) ?? [0, 0], [route.id], text),
    ],
  });
  return { ...poster, style: { ...poster.style, labelSize: size } };
}

describe('fitPosterView', () => {
  it('keeps the view when there is nothing to fit', () => {
    const empty = tinyPoster({ routes: [], stops: [] });
    expect(fitPosterView(empty)).toBe(empty.view);
    // Routes asked for that are not on the poster: nothing to fit either.
    const poster = tinyPoster();
    expect(fitPosterView(poster, { routeIds: ['r-missing'] })).toBe(poster.view);
  });

  it('fits every route inside the map box, inside the margin', () => {
    const poster = tinyPoster();
    const view = fitPosterView(poster);
    const box = mapBox(poster);
    const m = fitMargin(box) - 0.01;
    for (const route of TINY_ROUTES) {
      for (const p of route.geometry.coordinates[0] ?? []) {
        const [x, y] = onMap(p, view, box);
        expect(x).toBeGreaterThan(m);
        expect(x).toBeLessThan(box.width - m);
        expect(y).toBeGreaterThan(m);
        expect(y).toBeLessThan(box.height - m);
      }
    }
  });

  it('keeps every label inside the map in at least one of its places', () => {
    const poster = samplePoster('berlin-ubahn');
    const view = fitPosterView(poster);
    const box = mapBox(poster);
    for (const d of labelDecorations(poster, poster.stops)) {
      const [x, y] = onMap(d.at, view, box);
      const inside = d.boxes.some(
        (b) =>
          x + b.x0 >= -0.5 &&
          x + b.x1 <= box.width + 0.5 &&
          y + b.y0 >= -0.5 &&
          y + b.y1 <= box.height + 0.5,
      );
      expect(inside).toBe(true);
    }
  });

  it('fills the box: the content touches the margin on one axis', () => {
    // A wide network on portrait paper fills the width (labels included), not less.
    const poster = { ...samplePoster('berlin-ubahn'), stops: [] };
    const view = fitPosterView(poster);
    const box = mapBox(poster);
    const xs = routePoints(poster).map((p) => onMap(p, view, box)[0]);
    const m = fitMargin(box);
    expect(Math.min(...xs)).toBeCloseTo(m, 0);
    expect(Math.max(...xs)).toBeCloseTo(box.width - m, 0);
  });

  it('makes room for labels where they must stick out, and only there', () => {
    // A tall line: labels go beside it (room to spare across), so the height barely changes;
    // the end labels still need half a line of text above and below.
    const tall = line('r', [
      [13.4, 52.4],
      [13.4, 52.6],
    ]);
    const make = endsLabelled;
    const bare = fitPosterView(make(tall, ''));
    const labelled = fitPosterView(make(tall, 'Bahnhof Zoologischer Garten'));
    expect(labelled.zoom).toBeLessThan(bare.zoom);
    expect(labelled.zoom).toBeGreaterThan(bare.zoom - 0.1);
    // A short wide line whose end labels cannot both fit inside it: the map zooms out for them.
    const short = line('r', [
      [13.4, 52.5],
      [13.41, 52.5],
    ]);
    const plain = fitPosterView(make(short, ''));
    const big = fitPosterView(make(short, 'Bahnhof Zoologischer Garten', 40));
    expect(big.zoom).toBeLessThan(plain.zoom - 0.5);
    // Labels wider than the map never fit: at most 4 zoom levels out.
    const huge = fitPosterView(make(short, 'Bahnhof Zoologischer Garten und Umgebung', 90));
    expect(huge.zoom).toBeGreaterThanOrEqual(plain.zoom - 4 - 1e-3);
  });

  it('fits only the chosen routes, closer in', () => {
    const poster = tinyPoster();
    const all = fitPosterView(poster);
    const one = fitPosterView(poster, { routeIds: ['r-b'] });
    expect(one.zoom).toBeGreaterThanOrEqual(all.zoom);
    expect(fitPosterView(poster, { routeIds: [] })).toEqual(all);
  });

  it('keeps the bearing', () => {
    const poster = tinyPoster({ view: { center: [13.4, 52.52], zoom: 10, bearing: 25 } });
    expect(fitPosterView(poster).bearing).toBe(25);
  });

  it('shows a single stop with its neighborhood, not at street level', () => {
    const poster = tinyPoster({ routes: [], stops: [stopAt('only', [13.4, 52.52], [], 'Here')] });
    const view = fitPosterView(poster);
    expect(view.center[0]).toBeCloseTo(13.4, 1);
    expect(view.center[1]).toBeCloseTo(52.52, 1);
    // About 1.2 km across the map's shorter side: zoom 14 to 15 on A3 at Berlin's latitude.
    expect(view.zoom).toBeGreaterThan(13.5);
    expect(view.zoom).toBeLessThan(15.5);
    // A route of one point (degenerate geometry) behaves the same.
    const dot = tinyPoster({
      routes: [
        line('r', [
          [13.4, 52.52],
          [13.4, 52.52],
        ]),
      ],
      stops: [],
    });
    expect(fitPosterView(dot).zoom).toBeLessThan(15.5);
  });

  it('fits a route across the antimeridian the short way round', () => {
    const fiji = tinyPoster({
      routes: [
        line('r', [
          [179.5, -16.8],
          [179.9, -16.7],
          [-179.8, -16.6],
          [-179.4, -16.5],
        ]),
      ],
      stops: [
        stopAt('w', [179.5, -16.8], ['r'], 'West'),
        stopAt('e', [-179.4, -16.5], ['r'], 'East'),
      ],
    });
    const view = fitPosterView(fiji);
    expect(view.zoom).toBeGreaterThan(7);
    expect(Math.abs(view.center[0])).toBeGreaterThan(179);
    const box = mapBox(fiji);
    for (const p of routePoints(fiji)) {
      const [x, y] = onMap(p, view, box);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(box.width);
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThan(box.height);
    }
  });

  it('includes stops off the drawn lines', () => {
    const poster = tinyPoster({
      stops: [...tinyPoster().stops, stopAt('far', [13.5, 52.6], ['r-a'], 'Far away')],
    });
    const view = fitPosterView(poster);
    const [x, y] = onMap([13.5, 52.6], view, mapBox(poster));
    expect(x).toBeLessThan(mapBox(poster).width);
    expect(y).toBeGreaterThan(0);
  });
});

describe('label room', () => {
  it('estimates label widths without a font (deterministic)', () => {
    expect(estimateLabelWidth('', 10)).toBe(0);
    expect(estimateLabelWidth('iiii', 10)).toBeLessThan(estimateLabelWidth('MMMM', 10));
    expect(estimateLabelWidth('Alexanderplatz', 10)).toBeGreaterThan(60);
    expect(estimateLabelWidth('Alexanderplatz', 10)).toBeLessThan(110);
  });

  it('offers two places off the line for automatic labels and one for hand-placed ones', () => {
    const poster = tinyPoster();
    // The tiny routes run east-west at the first stop: above and below it.
    const [auto] = labelDecorations(poster, poster.stops);
    expect(auto?.boxes).toHaveLength(2);
    expect(auto?.boxes[0]?.y1).toBeLessThan(0);
    expect(auto?.boxes[1]?.y0).toBeGreaterThan(0);
    const placed = tinyPoster({
      stops: [
        {
          ...stopAt('p', [13.4, 52.52], ['r-a'], 'Placed'),
          label: { text: 'Placed', visible: true, offset: [30, -10], anchor: 'end' },
        },
      ],
    });
    const [hand] = labelDecorations(placed, placed.stops);
    expect(hand?.boxes).toHaveLength(1);
    expect(hand?.boxes[0]?.x1).toBeCloseTo(30);
    // Hidden or empty labels take no room.
    expect(labelDecorations(poster, [stopAt('x', [13.4, 52.52], [], '')])).toEqual([]);
  });

  it('knows the full-bleed card covers the bottom of the map', () => {
    const poster = tinyPoster();
    expect(coveredEdges(poster, 'full-bleed').bottom).toBeGreaterThan(200);
    expect(coveredEdges(poster, 'classic')).toEqual({ top: 0, bottom: 0 });
  });
});

describe('suggestOrientation', () => {
  it('suggests landscape for a wide network on portrait paper', () => {
    const wide = tinyPoster({
      routes: [
        line('r', [
          [13.0, 52.5],
          [13.8, 52.52],
        ]),
      ],
      stops: [],
    });
    const advice = suggestOrientation(wide);
    expect(advice?.orientation).toBe('landscape');
    expect(advice?.gain).toBeGreaterThan(1.25);
    // Already landscape: nothing to suggest.
    expect(
      suggestOrientation({ ...wide, layout: { ...wide.layout, orientation: 'landscape' } }),
    ).toBeNull();
  });

  it('suggests portrait for a tall network on landscape paper, nothing for a square one', () => {
    const tall = tinyPoster({
      routes: [
        line('r', [
          [13.4, 52.3],
          [13.41, 52.7],
        ]),
      ],
      stops: [],
    });
    expect(
      suggestOrientation({ ...tall, layout: { ...tall.layout, orientation: 'landscape' } })
        ?.orientation,
    ).toBe('portrait');
    const square = tinyPoster({
      routes: [
        line('r', [
          [13.3, 52.45],
          [13.46, 52.55],
        ]),
      ],
      stops: [],
    });
    expect(suggestOrientation(square)).toBeNull();
  });

  it('says nothing without routes, or for one stop', () => {
    expect(suggestOrientation(tinyPoster({ routes: [], stops: [] }))).toBeNull();
    expect(
      suggestOrientation(tinyPoster({ routes: [], stops: [stopAt('a', [13.4, 52.5], [], 'A')] })),
    ).toBeNull();
  });

  it('weighs the layout: a landscape map strip that is too short is no better', () => {
    // Classic landscape keeps a short map box: the wide Berlin U-Bahn prints about as large.
    const ubahn = samplePoster('berlin-ubahn');
    expect(suggestOrientation(ubahn)).toBeNull();
    expect(suggestOrientation(ubahn, { threshold: 0.5 })?.gain).toBeLessThan(1.25);
  });
});
