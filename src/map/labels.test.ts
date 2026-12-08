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
  it('tries right, left, above, below for a north-south line', () => {
    const spots = candidateSpots(snapped('s', [13.39, 52.52]), ctx());
    expect(spots.map((s) => s.anchor)).toEqual(['start', 'end', 'middle', 'middle']);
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
    const snaps = new Map(stops.map((s) => [s.id, snapped(s.id, [13.39, 52.52])] as const));
    const tiny = { width: 1, height: 1 };
    expect(placeLabels(stops, snaps, ctx({ bounds: tiny })).labels).toEqual([]);
    const forced = placeLabels(stops, snaps, ctx({ bounds: tiny, forcedStopId: 'B' }));
    expect(forced.labels.map((l) => l.stopId)).toEqual(['B']);
    expect(forced.hidden).toBe(1);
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
