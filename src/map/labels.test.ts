import { describe, expect, it } from 'vitest';
import type { LonLat } from '@/domain/geo';
import type { StopLabel } from '@/domain/poster';
import {
  candidateSpots,
  centeredOffset,
  isAutoOffset,
  labelBox,
  labelSide,
  leaderFor,
  placeLabel,
  placeLabels,
  screenOffsetToLonLat,
  type CollisionContext,
  type LabelStop,
} from './labels';
import type { SnappedStop } from './snap';

const label = (text: string, offset: [number, number] = [0, 0], visible = true): StopLabel => ({
  text,
  visible,
  offset,
  anchor: 'start',
});

/** A flat screen: 1 px per 0.0001°, y down, origin at (13.38, 52.53). */
const project = (p: LonLat): [number, number] => [(p[0] - 13.38) * 10000, (52.53 - p[1]) * 10000];

const ctx = (overrides: Partial<CollisionContext> = {}): CollisionContext => ({
  pxPerUnit: 0.5,
  labelSize: 10,
  bearing: 0,
  dotSize: () => 8,
  metersPerPixel: () => 5,
  project,
  measure: (text) => text.length * 6,
  ...overrides,
});

const snapped = (id: string, center: LonLat, tangent: [number, number] = [0, 1]): SnappedStop => ({
  stopId: id,
  lanes: [{ routeId: 'a', position: center }],
  center,
  tangent,
});

describe('labelSide', () => {
  it('faces right of a vertical line and up from a level one', () => {
    expect(labelSide([0, 1])[0]).toBe(1);
    expect(labelSide([0, -1])[0]).toBe(1);
    const level = labelSide([1, 0]);
    expect(level[0]).toBeCloseTo(0);
    expect(level[1]).toBe(-1);
  });
});

describe('placeLabel', () => {
  it('skips hidden and empty labels', () => {
    const s = snapped('s', [13.39, 52.52]);
    expect(placeLabel({ id: 's', label: label('X', [0, 0], false) }, s, ctx())).toBeNull();
    expect(placeLabel({ id: 's', label: label('   ') }, s, ctx())).toBeNull();
  });

  it('places an automatic label beside a north-south line, reading away from it', () => {
    const placed = placeLabel(
      { id: 's', label: label('Alex') },
      snapped('s', [13.39, 52.52]),
      ctx(),
    );
    expect(placed?.auto).toBe(true);
    expect(placed?.anchor).toBe('start');
    expect(placed?.pixelOffset[0]).toBeGreaterThan(4);
    expect(placed?.pixelOffset[1]).toBeCloseTo(0);
  });

  it('puts an automatic label above a level line', () => {
    const placed = placeLabel(
      { id: 's', label: label('Alex') },
      snapped('s', [13.39, 52.52], [1, 0]),
      ctx(),
    );
    expect(placed?.anchor).toBe('middle');
    expect(placed?.baseline).toBe('bottom');
    expect(placed?.pixelOffset[1]).toBeLessThan(0);
  });

  it("uses a user's offset in poster units and the document's anchor", () => {
    const placed = placeLabel(
      { id: 's', label: { ...label('Alex', [20, -10]), anchor: 'end' } },
      snapped('s', [13.39, 52.52]),
      ctx(),
    );
    expect(placed?.pixelOffset).toEqual([10, -5]);
    expect(placed?.anchor).toBe('end');
    expect(placed?.auto).toBe(false);
  });
});

describe('candidateSpots', () => {
  it('tries right, left, above, below, then the corners for a north-south line', () => {
    const spots = candidateSpots(snapped('s', [13.39, 52.52]), ctx());
    expect(spots.map((s) => s.anchor)).toEqual([
      'start',
      'end',
      'middle',
      'middle',
      'start',
      'start',
      'end',
      'end',
    ]);
    // Corners hang off the marker's corner: up-right first.
    expect(spots[4]?.baseline).toBe('bottom');
    expect(spots[4]?.pixelOffset[0]).toBeGreaterThan(0);
    expect(spots[4]?.pixelOffset[1]).toBeLessThan(0);
  });

  it('keeps clear of its own line when the stop has no dot', () => {
    const bare = ctx({ dotSize: () => 0 });
    const thin = candidateSpots(snapped('s', [13.39, 52.52]), bare)[0];
    const thick = candidateSpots(snapped('s', [13.39, 52.52]), { ...bare, lineWidth: 20 })[0];
    expect(thick?.pixelOffset[0]).toBeCloseTo((thin?.pixelOffset[0] ?? 0) + 10);
  });

  it('turns with the map', () => {
    // A north-south line on a map turned 90°: it runs left-right on screen.
    const spots = candidateSpots(snapped('s', [13.39, 52.52]), ctx({ bearing: 90 }));
    expect(spots[0]?.anchor).toBe('middle');
  });
});

const stopAt = (id: string, routes = 1, l = label(id)): LabelStop => ({
  id,
  label: l,
  routeIds: Array.from({ length: routes }, (_, i) => `r${i}`),
});

/** A 2-px obstacle at (cx, cy). */
const pin = (cx: number, cy: number) => ({ cx, cy, halfWidth: 1, halfHeight: 1, rotation: 0 });

/** A stop on the one route `line`. */
const onLine = (id: string): LabelStop => ({ ...stopAt(id), routeIds: ['line'] });

describe('placeLabels', () => {
  it('moves a label to its next spot when the first is taken, and hides it when none is free', () => {
    // Three stops on one north-south line, 12 px apart: labels would stack on top of each other.
    const stops = [stopAt('A'), stopAt('B'), stopAt('C')];
    const snaps = new Map(
      stops.map((s, i) => [s.id, snapped(s.id, [13.39, 52.52 - i * 0.0012])] as const),
    );
    const { labels, hidden } = placeLabels(stops, snaps, ctx());
    expect(labels.length + hidden).toBe(3);
    const boxes = labels.map((l) => {
      const at = project(l.position);
      return labelBox(
        [at[0] + l.pixelOffset[0], at[1] + l.pixelOffset[1]],
        l,
        l.text.length * 6,
        10,
      );
    });
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) {
        const a = boxes[i];
        const b = boxes[j];
        const overlap = a && b && a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
        expect(overlap).toBe(false);
      }
    }
  });

  it("places the user's labels and interchanges first", () => {
    const stops = [stopAt('plain'), stopAt('hub', 3), stopAt('mine', 1, label('mine', [30, 0]))];
    const snaps = new Map(stops.map((s) => [s.id, snapped(s.id, [13.39, 52.52])] as const));
    const { labels } = placeLabels(stops, snaps, ctx());
    expect(labels[0]?.stopId).toBe('mine');
    expect(labels[1]?.stopId).toBe('hub');
  });

  it("places a route's end stops before its plain stops", () => {
    const stops = [onLine('first'), onLine('middle'), onLine('other'), onLine('last')];
    const snaps = new Map(stops.map((s) => [s.id, snapped(s.id, [13.39, 52.52])] as const));
    const { labels } = placeLabels(stops, snaps, ctx());
    expect(labels.slice(0, 2).map((l) => l.stopId)).toEqual(['first', 'last']);
  });

  it('keeps automatic labels inside the map', () => {
    const stops = [stopAt('Edge')];
    // At the right edge of a 100-px map: the right-hand spot would spill out, so go left.
    const snaps = new Map([['Edge', snapped('Edge', [13.389, 52.52])]]);
    const { labels } = placeLabels(stops, snaps, ctx({ bounds: { width: 100, height: 200 } }));
    expect(labels[0]?.anchor).toBe('end');
  });

  it('prefers a spot off the route lines', () => {
    const stops = [stopAt('S')];
    const snaps = new Map([['S', snapped('S', [13.39, 52.52])]]);
    // A line right through the right-hand spot.
    const lines = [
      [
        [110, 95],
        [140, 105],
      ] as [number, number][],
    ];
    const { labels } = placeLabels(stops, snaps, ctx({ lines }));
    expect(labels[0]?.anchor).toBe('end');
  });

  it('always shows the selected stop and the user-placed labels', () => {
    const stops = [stopAt('A'), stopAt('B')];
    // Both stops at (100, 100), the map's corner: no label fits inside.
    const snaps = new Map(stops.map((s) => [s.id, snapped(s.id, [13.39, 52.52])] as const));
    const tiny = { width: 101, height: 101 };
    const none = placeLabels(stops, snaps, ctx({ bounds: tiny }));
    expect(none.labels).toEqual([]);
    expect(none.hidden).toBe(2);
    const forced = placeLabels(stops, snaps, ctx({ bounds: tiny, forcedStopId: 'B' }));
    expect(forced.labels.map((l) => l.stopId)).toEqual(['B']);
    expect(forced.hidden).toBe(1);
  });

  it('skips stops off the map without counting them as hidden', () => {
    const stops = [stopAt('On'), stopAt('Off')];
    const snaps = new Map([
      ['On', snapped('On', [13.385, 52.525])],
      ['Off', snapped('Off', [13.5, 52.4])],
    ]);
    const { labels, hidden } = placeLabels(
      stops,
      snaps,
      ctx({ bounds: { width: 200, height: 200 } }),
    );
    expect(labels.map((l) => l.stopId)).toEqual(['On']);
    expect(hidden).toBe(0);
  });

  it('never puts an automatic label under a sticker or card', () => {
    const stops = [stopAt('Ruhleben')];
    const snaps = new Map([['Ruhleben', snapped('Ruhleben', [13.39, 52.52])]]);
    // The stop is at (100, 100); a sticker right of it, turned 20°.
    const sticker = { cx: 140, cy: 100, halfWidth: 25, halfHeight: 25, rotation: 20 };
    const { labels } = placeLabels(stops, snaps, ctx({ obstacles: [sticker] }));
    expect(labels[0]?.anchor).toBe('end');
    // Covering every spot: the label is left out (and counted) rather than drawn under it.
    const big = { cx: 100, cy: 100, halfWidth: 200, halfHeight: 200, rotation: 0 };
    const covered = placeLabels(stops, snaps, ctx({ obstacles: [big] }));
    expect(covered.labels).toEqual([]);
    expect(covered.hidden).toBe(1);
  });

  it('keeps clear of a thick line, not just its center', () => {
    const stops = [stopAt('S')];
    const snaps = new Map([['S', snapped('S', [13.39, 52.52])]]);
    // A horizontal line 8 px below the right-hand spot's box (which spans y 94..106).
    const lines = [
      [
        [105, 114],
        [160, 114],
      ] as [number, number][],
    ];
    const thin = placeLabels(stops, snaps, ctx({ lines }));
    expect(thin.labels[0]?.anchor).toBe('start');
    const thick = placeLabels(stops, snaps, ctx({ lines, lineWidth: 20 }));
    expect(thick.labels[0]?.anchor).toBe('end');
  });

  it('uses a corner when the straight spots are taken', () => {
    // The stop is at (100, 100). Small obstacles sit in the right, left, above and below spots.
    const stops = [stopAt('S')];
    const snaps = new Map([['S', snapped('S', [13.39, 52.52])]]);
    const obstacles = [pin(112, 100), pin(88, 100), pin(100, 88), pin(100, 112)];
    const { labels } = placeLabels(stops, snaps, ctx({ obstacles }));
    expect(labels[0]?.anchor).toBe('start');
    expect(labels[0]?.baseline).toBe('bottom');
  });

  it('places 300 stops quickly', () => {
    const stops = Array.from({ length: 300 }, (_, i) => onLine(`Stop number ${i}`));
    const snaps = new Map(
      stops.map(
        (s, i) =>
          [
            s.id,
            snapped(s.id, [13.38 + (i % 20) * 0.003, 52.52 - Math.floor(i / 20) * 0.003]),
          ] as const,
      ),
    );
    const lines = Array.from({ length: 15 }, (_, row) =>
      Array.from({ length: 20 }, (_unused, col) => [col * 30, row * 30 + 100] as [number, number]),
    );
    const started = performance.now();
    const { labels, hidden } = placeLabels(
      stops,
      snaps,
      ctx({ lines, bounds: { width: 700, height: 600 } }),
    );
    expect(labels.length + hidden).toBe(300);
    expect(performance.now() - started).toBeLessThan(200);
  });
});

describe('leaders', () => {
  it('appear only for labels moved far from their dot', () => {
    expect(leaderFor([12, 0], 'start', 8, 10)).toBeNull();
    const leader = leaderFor([80, 40], 'start', 8, 10);
    expect(leader).not.toBeNull();
    // It starts at the dot's edge and ends just before the text.
    expect(Math.hypot(...(leader?.from ?? [0, 0]))).toBeCloseTo(5, 0);
    expect(leader?.to[0]).toBeLessThan(80);
  });

  it('meets a centered label from above or below', () => {
    const below = leaderFor([0, 80], 'middle', 8, 10);
    expect(below?.to[1]).toBeLessThan(80);
    const above = leaderFor([0, -80], 'middle', 8, 10);
    expect(above?.to[1]).toBeGreaterThan(-80);
  });

  it('turns screen offsets into map positions', () => {
    const p = screenOffsetToLonLat([13.39, 52.52], [0, -100], 0, 14);
    expect(p[0]).toBeCloseTo(13.39, 9);
    expect(p[1]).toBeGreaterThan(52.52);
  });
});

describe('isAutoOffset', () => {
  it('is true only for exactly [0, 0]', () => {
    expect(isAutoOffset([0, 0])).toBe(true);
    expect(isAutoOffset([0.1, 0])).toBe(false);
  });
});

describe('centeredOffset', () => {
  it('turns a label hanging above or below its dot into a centered one, without a jump', () => {
    expect(centeredOffset({ pixelOffset: [0, -12], baseline: 'bottom' }, 10)).toEqual([0, -17]);
    expect(centeredOffset({ pixelOffset: [0, 12], baseline: 'top' }, 10)).toEqual([0, 17]);
    expect(centeredOffset({ pixelOffset: [8, 1], baseline: 'center' }, 10)).toEqual([8, 1]);
  });
});
