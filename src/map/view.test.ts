import { describe, expect, it } from 'vitest';
import {
  fitView,
  fromDeckViewState,
  normalizeBearing,
  project,
  sameView,
  toDeckViewState,
  unproject,
  unwrapLongitudes,
  viewBounds,
} from './view';

describe('poster view <-> deck view', () => {
  const view = { center: [13.4, 52.52] as [number, number], zoom: 12, bearing: 10 };

  it('uses the poster zoom at 1,000 px and shifts it for other widths', () => {
    expect(toDeckViewState(view, 1000).zoom).toBe(12);
    expect(toDeckViewState(view, 500).zoom).toBeCloseTo(11);
    expect(toDeckViewState(view, 2000).zoom).toBeCloseTo(13);
  });

  it('round-trips at any width', () => {
    for (const width of [250, 1000, 4096]) {
      expect(sameView(fromDeckViewState(toDeckViewState(view, width), width), view)).toBe(true);
    }
  });

  it('cleans what deck.gl reports: wraps longitude, clamps latitude and zoom, folds bearing', () => {
    const v = fromDeckViewState(
      { longitude: 190, latitude: 89, zoom: 40, bearing: 270, pitch: 0 },
      1000,
    );
    expect(v.center[0]).toBeCloseTo(-170);
    expect(v.center[1]).toBeLessThan(85.06);
    expect(v.zoom).toBe(22);
    expect(v.bearing).toBe(-90);
    expect(
      fromDeckViewState({ longitude: 0, latitude: 0, zoom: -3, bearing: 0, pitch: 0 }, 1000).zoom,
    ).toBe(0);
  });

  it('folds bearings into -180..180', () => {
    expect(normalizeBearing(190)).toBe(-170);
    expect(normalizeBearing(-180)).toBe(180);
    expect(normalizeBearing(720)).toBe(0);
  });
});

describe('Web Mercator', () => {
  it('projects and unprojects', () => {
    expect(project([0, 0])).toEqual([256, 256]);
    const p = unproject(project([13.4, 52.52]));
    expect(p[0]).toBeCloseTo(13.4, 9);
    expect(p[1]).toBeCloseTo(52.52, 9);
  });
});

describe('fitView', () => {
  const points: [number, number][] = [
    [13.3, 52.5],
    [13.5, 52.55],
  ];

  it('is null without points', () => {
    expect(fitView([], { width: 800, height: 600 })).toBeNull();
  });

  it('fits the points inside the padded box', () => {
    const box = { width: 800, height: 1000 };
    const view = fitView(points, box, { padding: 50 });
    expect(view).not.toBeNull();
    if (!view) return;
    const scale = 2 ** view.zoom;
    const c = project(view.center);
    for (const p of points) {
      const [x, y] = project(p);
      const sx = (x - c[0]) * scale + box.width / 2;
      const sy = (y - c[1]) * scale + box.height / 2;
      expect(sx).toBeGreaterThanOrEqual(49.9);
      expect(sx).toBeLessThanOrEqual(box.width - 49.9);
      expect(sy).toBeGreaterThanOrEqual(49.9);
      expect(sy).toBeLessThanOrEqual(box.height - 49.9);
    }
  });

  it('shifts the center away from a wider padding', () => {
    const even = fitView(points, { width: 800, height: 800 }, { padding: 40 });
    const right = fitView(
      points,
      { width: 800, height: 800 },
      { padding: { top: 40, right: 240, bottom: 40, left: 40 } },
    );
    // More room on the right: the map's center moves east of the routes' center.
    expect(right?.center[0]).toBeGreaterThan(even?.center[0] ?? Infinity);
    expect(right?.zoom).toBeLessThan(even?.zoom ?? -Infinity);
  });

  it('keeps the bearing and caps the zoom for a single point', () => {
    const view = fitView([[13.4, 52.5]], { width: 800, height: 800 }, { bearing: 30, maxZoom: 15 });
    expect(view?.bearing).toBe(30);
    expect(view?.zoom).toBe(15);
  });

  it('shows at least minSpanMeters across the shorter side', () => {
    const view = fitView([[13.4, 52.5]], { width: 800, height: 600 }, { minSpanMeters: 1000 });
    if (!view) throw new Error('no view');
    // Meters across the 600 - 80 units left inside the padding, at that zoom.
    const metersPerUnit =
      (40075016.686 * Math.cos((52.5 * Math.PI) / 180)) / (512 * 2 ** view.zoom);
    expect(520 * metersPerUnit).toBeCloseTo(1000, -1);
  });

  it('keeps decorations inside, each where it sticks out least', () => {
    const box = { width: 800, height: 800 };
    const pts: [number, number][] = [
      [13.3, 52.5],
      [13.5, 52.5],
    ];
    const plain = fitView(pts, box, { padding: 20 });
    // A label right of the east end can also go left of it: it goes inside, nothing changes.
    const flips = fitView(pts, box, {
      padding: 20,
      decorations: [
        {
          at: [13.5, 52.5],
          boxes: [
            { x0: 10, y0: -10, x1: 200, y1: 10 },
            { x0: -200, y0: -10, x1: -10, y1: 10 },
          ],
        },
      ],
    });
    expect(flips?.zoom).toBeCloseTo(plain?.zoom ?? 0, 3);
    // One that can only go right makes the map zoom out and shift west.
    const right = fitView(pts, box, {
      padding: 20,
      decorations: [{ at: [13.5, 52.5], boxes: [{ x0: 10, y0: -10, x1: 200, y1: 10 }] }],
    });
    expect(right?.zoom).toBeLessThan(plain?.zoom ?? 0);
    expect(right?.center[0]).toBeGreaterThan(plain?.center[0] ?? 0);
  });

  it('fits across the antimeridian the short way round', () => {
    const view = fitView(
      [
        [179.6, -17],
        [-179.6, -16],
      ],
      { width: 800, height: 800 },
    );
    expect(view?.zoom).toBeGreaterThan(7);
    expect(Math.abs(view?.center[0] ?? 0)).toBeGreaterThan(179.9);
  });
});

describe('unwrapLongitudes', () => {
  it('leaves ordinary points alone', () => {
    const pts: [number, number][] = [
      [13.3, 52.5],
      [13.5, 52.6],
    ];
    expect(unwrapLongitudes(pts)).toEqual(pts);
    expect(unwrapLongitudes([])).toEqual([]);
  });

  it('moves points west of the seam one turn east', () => {
    expect(
      unwrapLongitudes([
        [179.5, 0],
        [-179.5, 1],
      ]),
    ).toEqual([
      [179.5, 0],
      [180.5, 1],
    ]);
  });

  it('puts the seam in the widest empty arc', () => {
    const world: [number, number][] = [
      [-170, 0],
      [-60, 0],
      [50, 0],
      [160, 0],
    ];
    // Empty arcs: 110°, 110°, 110° and 30° across the antimeridian: cut at the first 110° one.
    const lons = unwrapLongitudes(world).map((p) => p[0]);
    expect(Math.max(...lons) - Math.min(...lons)).toBe(250);
    // Evenly spread round the globe: nothing shorter exists, nothing moves.
    const even: [number, number][] = [
      [-135, 0],
      [-45, 0],
      [45, 0],
      [135, 0],
    ];
    expect(unwrapLongitudes(even)).toEqual(even);
  });
});

describe('viewBounds', () => {
  const box = { width: 900, height: 1200 };

  it('is the box around what the map shows, centered on the view', () => {
    const view = { center: [13.4, 52.5] as [number, number], zoom: 11, bearing: 0 };
    const [west, south, east, north] = viewBounds(view, box);
    expect((west + east) / 2).toBeCloseTo(13.4, 6);
    // 900 units at zoom 11: 900 / (512 * 2^11) of the world's width.
    expect(east - west).toBeCloseTo((900 / (512 * 2 ** 11)) * 360, 6);
    expect(south).toBeLessThan(52.5);
    expect(north).toBeGreaterThan(52.5);
    // Fitting the box again gives the same view back.
    const refit = fitView(
      [
        [west, south],
        [east, north],
      ],
      box,
      { padding: 0 },
    );
    expect(refit?.zoom).toBeCloseTo(11, 3);
    expect(refit?.center[0]).toBeCloseTo(13.4, 5);
  });

  it('grows around a turned map', () => {
    const view = { center: [13.4, 52.5] as [number, number], zoom: 11, bearing: 0 };
    const [w0, s0, e0, n0] = viewBounds(view, box);
    const [w1, s1, e1, n1] = viewBounds({ ...view, bearing: 30 }, box);
    expect(e1 - w1).toBeGreaterThan(e0 - w0);
    expect(n1 - s1).toBeLessThan(n0 - s0 + 1); // still a sane box
    expect(s1).toBeLessThan(52.5);
  });
});
