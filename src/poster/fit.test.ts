import { describe, expect, it } from 'vitest';
import { project } from '@/map/view';
import { coveredEdges, fitPosterView, labelPadding, mapBox } from './fit';
import { TINY_ROUTES, tinyPoster } from './test-poster';

/** Where a point lands in the map box (poster units at a 1,000-px poster) for a view. */
function onMap(
  p: [number, number],
  view: { center: [number, number]; zoom: number },
  box: { width: number; height: number },
): [number, number] {
  const scale = 2 ** view.zoom;
  const c = project(view.center);
  const q = project(p);
  return [(q[0] - c[0]) * scale + box.width / 2, (q[1] - c[1]) * scale + box.height / 2];
}

describe('fitPosterView', () => {
  it('keeps the view when there is nothing to fit', () => {
    const empty = tinyPoster({ routes: [], stops: [] });
    expect(fitPosterView(empty)).toBe(empty.view);
  });

  it('fits every route inside the map box', () => {
    const poster = tinyPoster();
    const view = fitPosterView(poster);
    const box = mapBox(poster);
    for (const route of TINY_ROUTES) {
      for (const part of route.geometry.coordinates.slice(0, 1)) {
        for (const p of part) {
          const [x, y] = onMap(p, view, box);
          expect(x).toBeGreaterThan(0);
          expect(x).toBeLessThan(box.width);
          expect(y).toBeGreaterThan(0);
          expect(y).toBeLessThan(box.height);
        }
      }
    }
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
});

describe('padding', () => {
  it('leaves room for labels on the right and the top', () => {
    const poster = tinyPoster();
    const pad = labelPadding(poster, poster.routes, mapBox(poster));
    expect(typeof pad).toBe('object');
    if (typeof pad === 'number') return;
    expect(pad.right).toBeGreaterThan(pad.left);
    expect(pad.top).toBeGreaterThan(pad.bottom);
  });

  it('is even without labels', () => {
    const poster = tinyPoster({ stops: [] });
    const pad = labelPadding(poster, poster.routes, mapBox(poster));
    if (typeof pad === 'number') return;
    expect(pad.right).toBe(pad.left);
    expect(pad.top).toBe(pad.bottom);
  });

  it('knows the full-bleed card covers the bottom of the map', () => {
    const poster = tinyPoster();
    expect(coveredEdges(poster, 'full-bleed').bottom).toBeGreaterThan(200);
    expect(coveredEdges(poster, 'classic')).toEqual({ top: 0, bottom: 0 });
  });
});
