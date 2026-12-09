import { describe, expect, it } from 'vitest';
import { BoxGrid, hitsObstacle, inflate, obstacleBounds } from './box-grid';

const box = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1 });

describe('BoxGrid', () => {
  it('finds overlapping boxes, skipping the asker’s own', () => {
    const grid = new BoxGrid(10);
    grid.add(box(0, 0, 15, 15), 'a');
    grid.add(box(100, 100, 120, 105), 'b');
    expect(grid.hits(box(10, 10, 30, 30))).toBe(true);
    expect(grid.hits(box(10, 10, 30, 30), 'a')).toBe(false);
    expect(grid.hits(box(16, 16, 99, 99))).toBe(false);
    // Touching edges do not overlap.
    expect(grid.hits(box(15, 0, 20, 5))).toBe(false);
    expect(grid.hits(box(-50, -50, -40, -40))).toBe(false);
  });

  it('ignores absurd boxes instead of visiting millions of cells', () => {
    const grid = new BoxGrid(10);
    grid.add(box(-1e7, -1e7, 1e7, 1e7), 'huge');
    grid.add(box(Number.NaN, 0, 1, 1), 'nan');
    expect(grid.hits(box(0, 0, 5, 5))).toBe(false);
    expect(grid.hits(box(-1e7, -1e7, 1e7, 1e7))).toBe(false);
  });

  it('inflates boxes', () => {
    expect(inflate(box(0, 0, 1, 1), 2)).toEqual(box(-2, -2, 3, 3));
  });
});

describe('obstacles', () => {
  const square = { cx: 0, cy: 0, halfWidth: 10, halfHeight: 10, rotation: 45 };

  it('bounds a turned rectangle', () => {
    const b = obstacleBounds(square);
    expect(b.x1).toBeCloseTo(10 * Math.SQRT2);
    expect(obstacleBounds({ ...square, rotation: 0 })).toEqual(box(-10, -10, 10, 10));
  });

  it('tells a box beside a turned square’s corner from one that touches it', () => {
    // The diamond's bounding box reaches 14.1, but near its corner (12, 12) it is empty.
    expect(hitsObstacle(box(11, 11, 13, 13), square)).toBe(false);
    expect(hitsObstacle(box(11, 11, 13, 13), { ...square, rotation: 0 })).toBe(false);
    expect(hitsObstacle(box(5, 5, 13, 13), square)).toBe(true);
    expect(hitsObstacle(box(13, -1, 20, 1), square)).toBe(true);
    expect(hitsObstacle(box(15, -1, 20, 1), square)).toBe(false);
  });
});
