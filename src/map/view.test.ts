import { describe, expect, it } from 'vitest';
import {
  fitView,
  fromDeckViewState,
  normalizeBearing,
  project,
  sameView,
  toDeckViewState,
  unproject,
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
});
