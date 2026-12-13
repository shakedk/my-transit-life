import { describe, expect, it } from 'vitest';
import {
  bounds,
  fromLocal,
  groundToScreen,
  lineLength,
  metersPerPixel,
  nearestOnLine,
  screenToGround,
  toLocal,
} from './geo-math';

describe('metersPerPixel', () => {
  it('halves with every zoom level and shrinks toward the poles', () => {
    const z10 = metersPerPixel(52.5, 10);
    expect(metersPerPixel(52.5, 11)).toBeCloseTo(z10 / 2);
    expect(metersPerPixel(0, 10)).toBeGreaterThan(z10);
    // 512-px tiles: about 78 km per pixel at zoom 0 on the equator.
    expect(metersPerPixel(0, 0)).toBeCloseTo(78271.5, 0);
  });
});

describe('local projection', () => {
  it('round-trips', () => {
    const ref: [number, number] = [13.4, 52.52];
    const p: [number, number] = [13.41, 52.53];
    const back = fromLocal(ref, toLocal(ref, p));
    expect(back[0]).toBeCloseTo(p[0], 9);
    expect(back[1]).toBeCloseTo(p[1], 9);
  });

  it('measures a degree of latitude as about 111 km', () => {
    expect(toLocal([0, 0], [0, 1])[1]).toBeCloseTo(111319, -2);
  });
});

describe('nearestOnLine', () => {
  it('returns null for an empty, one-point or zero-length line', () => {
    expect(nearestOnLine([], [0, 0])).toBeNull();
    expect(nearestOnLine([[13, 52]], [13, 52])).toBeNull();
    expect(
      nearestOnLine(
        [
          [13, 52],
          [13, 52],
        ],
        [13, 52],
      ),
    ).toBeNull();
  });

  it('finds the perpendicular foot and the tangent', () => {
    const line = [
      [13.38, 52.52],
      [13.4, 52.52],
    ];
    const near = nearestOnLine(line, [13.39, 52.521]);
    expect(near?.point[0]).toBeCloseTo(13.39, 6);
    expect(near?.point[1]).toBeCloseTo(52.52, 6);
    expect(near?.distance).toBeCloseTo(111, 0);
    expect(near?.tangent[0]).toBeCloseTo(1);
    expect(near?.tangent[1]).toBeCloseTo(0);
  });

  it('clamps to the line ends', () => {
    const near = nearestOnLine(
      [
        [13.38, 52.52],
        [13.39, 52.52],
      ],
      [13.5, 52.52],
    );
    expect(near?.point).toEqual([13.39, 52.52]);
  });
});

describe('screen and ground directions', () => {
  it('are the same with north up', () => {
    const right = screenToGround(10, 0, 0);
    expect(right[0]).toBeCloseTo(10);
    expect(right[1]).toBeCloseTo(0);
    const up = screenToGround(0, -10, 0);
    expect(up[0]).toBeCloseTo(0);
    expect(up[1]).toBeCloseTo(10);
  });

  it('turn with the bearing and invert each other', () => {
    // Bearing 90: the map's top points east, so screen-up is east.
    const up = screenToGround(0, -10, 90);
    expect(up[0]).toBeCloseTo(10);
    expect(up[1]).toBeCloseTo(0);
    const [x, y] = groundToScreen(...screenToGround(3, 4, 37), 37);
    expect(x).toBeCloseTo(3);
    expect(y).toBeCloseTo(4);
  });
});

describe('lineLength and bounds', () => {
  it('measures lines and boxes points', () => {
    expect(lineLength([])).toBe(0);
    expect(
      lineLength([
        [0, 0],
        [0, 1],
      ]),
    ).toBeCloseTo(111319, -2);
    expect(bounds([])).toBeNull();
    expect(
      bounds([
        [1, 2],
        [-1, 5],
      ]),
    ).toEqual([-1, 2, 1, 5]);
  });
});
