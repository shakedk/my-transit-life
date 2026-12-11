import { describe, expect, it } from 'vitest';
import { SegmentGrid, segmentHitsRect } from './segment-grid';

const box = { x0: 10, y0: 10, x1: 20, y1: 20 };

describe('segmentHitsRect', () => {
  it('sees crossings, ends inside and misses', () => {
    expect(segmentHitsRect([0, 15], [30, 15], box)).toBe(true);
    expect(segmentHitsRect([15, 15], [100, 100], box)).toBe(true);
    expect(segmentHitsRect([0, 0], [30, 5], box)).toBe(false);
    expect(segmentHitsRect([0, 30], [30, 30], box)).toBe(false);
    // Vertical and degenerate segments.
    expect(segmentHitsRect([15, 0], [15, 5], box)).toBe(false);
    expect(segmentHitsRect([15, 12], [15, 12], box)).toBe(true);
  });
});

describe('SegmentGrid', () => {
  it('finds lines across many cells and ignores far ones', () => {
    const grid = new SegmentGrid([
      [
        [0, 15],
        [500, 15],
      ],
      [
        [1000, 1000],
        [1010, 1010],
      ],
    ]);
    expect(grid.hits(box)).toBe(true);
    expect(grid.hits({ x0: 400, y0: 400, x1: 420, y1: 420 })).toBe(false);
    expect(grid.hits({ x0: 1003, y0: 1003, x1: 1004, y1: 1004 })).toBe(true);
  });

  it('copes with no lines and one-point lines', () => {
    expect(new SegmentGrid([]).hits(box)).toBe(false);
    expect(new SegmentGrid([[[15, 15]]]).hits(box)).toBe(false);
  });
});
