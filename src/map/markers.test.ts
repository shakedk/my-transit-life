import { describe, expect, it } from 'vitest';
import { toLocal } from './geo-math';
import {
  buildMarkers,
  crowdingScales,
  laneClusters,
  MIN_CROWD_SCALE,
  strokeWidthFor,
  type ResolvedDot,
} from './markers';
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

  it('keeps an interchange capsule square to the line when its lane points sit apart', () => {
    // An east-west line; the two lanes' nearest points are 5 m apart along it, 6 m across.
    const skewed: SnappedStop = {
      stopId: 'skew',
      lanes: [
        { routeId: 'a', position: [13.39, 52.52] },
        { routeId: 'b', position: [13.39 + 5 / 67_800, 52.52 + 6 / 111_320] },
      ],
      center: [13.39, 52.52],
      tangent: [1, 0],
    };
    const markers = buildMarkers([skewed], () => dot('circle'), 14, 4);
    const [a, b] = markers.fills[0]?.path ?? [];
    if (!a || !b) throw new Error('no capsule');
    const d = toLocal(a, b);
    expect(Math.abs(d[0])).toBeLessThan(0.01);
    expect(d[1]).toBeCloseTo(6, 0);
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

/** A one-lane stop `px` pixels east of `single` at zoom 14 (512-px tiles). */
function eastOf(id: string, px: number): SnappedStop {
  const lon = 13.39 + (px * 360) / (512 * 2 ** 14);
  return {
    stopId: id,
    lanes: [{ routeId: 'a', position: [lon, 52.52] }],
    center: [lon, 52.52],
    tangent: [1, 0],
  };
}

describe('crowdingScales', () => {
  it('shrinks dots that would overlap, down to a floor, and leaves roomy ones alone', () => {
    const stops = [single, eastOf('near', 7), eastOf('far', 200)];
    const scales = crowdingScales(stops, () => 10, 14);
    expect(scales.get('one')).toBeLessThan(1);
    expect(scales.get('near')).toBeLessThan(1);
    expect(scales.has('far')).toBe(false);
    // Very close stops stop shrinking at the floor.
    const tight = crowdingScales([single, eastOf('touching', 1)], () => 10, 14);
    expect(tight.get('one')).toBe(MIN_CROWD_SCALE);
    // At a closer zoom the same stops have room.
    expect(crowdingScales(stops, () => 10, 16).size).toBe(0);
  });

  it('never shrinks an interchange; its neighbor makes room', () => {
    const scales = crowdingScales([pair, eastOf('next', 8)], () => 10, 14);
    expect(scales.has('two')).toBe(false);
    expect(scales.get('next')).toBe(MIN_CROWD_SCALE);
  });

  it('ignores stops without a dot', () => {
    const scales = crowdingScales(
      [single, eastOf('hidden', 2)],
      (id) => (id === 'hidden' ? 0 : 10),
      14,
    );
    expect(scales.size).toBe(0);
    expect(crowdingScales([], () => 10, 14).size).toBe(0);
  });

  it('draws crowded circles smaller, keeping the outline weight', () => {
    const m = buildMarkers([single, eastOf('near', 8)], () => dot('circle', 10), 14, 4);
    const [a] = m.circles;
    expect(a?.radius).toBeLessThan(5);
    expect(a?.strokeWidth).toBeCloseTo(strokeWidthFor('circle', 10), 6);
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
