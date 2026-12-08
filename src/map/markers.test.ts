import { describe, expect, it } from 'vitest';
import { toLocal } from './geo-math';
import { buildMarkers, laneClusters, strokeWidthFor, type ResolvedDot } from './markers';
import type { SnappedStop } from './snap';

const dot = (shape: ResolvedDot['shape'], size = 10): ResolvedDot => ({
  shape,
  size,
  fill: '#ffffff',
  stroke: '#000000',
});

const single: SnappedStop = {
  stopId: 'one',
  lanes: [{ routeId: 'a', position: [13.39, 52.52] }],
  center: [13.39, 52.52],
  tangent: [1, 0],
};

// Two lanes 6 m apart: side by side at zoom 14 (about 6 m per pixel).
const pair: SnappedStop = {
  stopId: 'two',
  lanes: [
    { routeId: 'a', position: [13.39, 52.52] },
    { routeId: 'b', position: [13.39, 52.52 + 6 / 111320] },
  ],
  center: [13.39, 52.52 + 3 / 111320],
  tangent: [1, 0],
};

describe('buildMarkers', () => {
  it('draws nothing for no dot, "none" or size 0', () => {
    for (const d of [null, dot('none'), dot('circle', 0)]) {
      const m = buildMarkers([single], () => d, 14, 4);
      expect([...m.circles, ...m.strokes, ...m.fills]).toEqual([]);
    }
  });

  it('draws a one-lane stop as a pixel circle', () => {
    const m = buildMarkers([single], () => dot('circle', 10), 14, 4);
    expect(m.circles).toHaveLength(1);
    expect(m.circles[0]).toMatchObject({ stopId: 'one', radius: 5, fill: [255, 255, 255, 255] });
    expect(m.strokes).toEqual([]);
  });

  it('draws an interchange as a capsule from lane to lane, outline under fill', () => {
    const m = buildMarkers([pair], () => dot('ring', 10), 14, 4, 1);
    expect(m.circles).toEqual([]);
    expect(m.strokes).toHaveLength(1);
    expect(m.fills).toHaveLength(1);
    expect(m.strokes[0]?.path).toEqual([pair.lanes[0]?.position, pair.lanes[1]?.position]);
    expect(m.fills[0]?.width).toBeLessThan(m.strokes[0]?.width ?? 0);
    expect(m.strokes[0]?.rounded).toBe(true);
  });

  it('draws squares square to the line and bars across it', () => {
    const square = buildMarkers([single], () => dot('square', 10), 14, 4);
    expect(square.strokes[0]?.rounded).toBe(false);
    const [a, b] = square.strokes[0]?.path ?? [];
    // Across a line running east means north–south.
    const d = toLocal(a ?? [0, 0], b ?? [0, 0]);
    expect(Math.abs(d[0])).toBeLessThan(1e-6);
    expect(Math.abs(d[1])).toBeGreaterThan(0);
    const bar = buildMarkers([pair], () => dot('bar', 10), 14, 4, 1);
    expect(bar.strokes).toHaveLength(1);
    expect(bar.fills).toEqual([]);
  });

  it('splits a stop served on two separate streets into two markers', () => {
    const apart: SnappedStop = {
      ...pair,
      lanes: [
        { routeId: 'a', position: [13.39, 52.52] },
        { routeId: 'b', position: [13.39, 52.52 + 400 / 111320] },
      ],
    };
    const m = buildMarkers([apart], () => dot('circle', 10), 14, 4, 1);
    expect(m.circles).toHaveLength(2);
    expect(m.strokes).toEqual([]);
  });
});

describe('laneClusters', () => {
  it('groups neighbors closer than the gap', () => {
    const lanes: [number, number][] = [
      [0, 0],
      [0, 0.00001],
      [0, 0.01],
    ];
    expect(laneClusters(lanes, 50).map((c) => c.length)).toEqual([2, 1]);
    expect(laneClusters([], 50)).toEqual([]);
  });
});

describe('strokeWidthFor', () => {
  it('makes rings thicker than circles, never under a pixel', () => {
    expect(strokeWidthFor('ring', 10)).toBeGreaterThan(strokeWidthFor('circle', 10));
    expect(strokeWidthFor('circle', 1)).toBe(1);
  });
});
