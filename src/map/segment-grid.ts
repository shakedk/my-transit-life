// A uniform grid over screen-space line segments, to ask "does this box touch a route line?"
// quickly while placing labels (thousands of segments, hundreds of boxes, four spots each).

type Point = readonly [number, number];

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** True when segment a–b touches the rectangle (Liang–Barsky clipping). */
export function segmentHitsRect(a: Point, b: Point, r: Rect): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edges: [number, number][] = [
    [-dx, a[0] - r.x0],
    [dx, r.x1 - a[0]],
    [-dy, a[1] - r.y0],
    [dy, r.y1 - a[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return false;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return false;
      if (t < t1) t1 = t;
    }
  }
  return true;
}

export class SegmentGrid {
  private readonly cells = new Map<string, number[]>();
  private readonly segments: [Point, Point][] = [];

  constructor(
    lines: readonly (readonly Point[])[],
    private readonly cell = 32,
  ) {
    for (const line of lines) {
      for (let i = 0; i + 1 < line.length; i += 1) {
        const a = line[i];
        const b = line[i + 1];
        if (!a || !b) continue;
        const index = this.segments.length;
        this.segments.push([a, b]);
        this.forCells(
          {
            x0: Math.min(a[0], b[0]),
            y0: Math.min(a[1], b[1]),
            x1: Math.max(a[0], b[0]),
            y1: Math.max(a[1], b[1]),
          },
          (key) => {
            const list = this.cells.get(key);
            if (list) list.push(index);
            else this.cells.set(key, [index]);
          },
        );
      }
    }
  }

  private forCells(r: Rect, visit: (key: string) => void): void {
    const cx0 = Math.floor(r.x0 / this.cell);
    const cx1 = Math.floor(r.x1 / this.cell);
    const cy0 = Math.floor(r.y0 / this.cell);
    const cy1 = Math.floor(r.y1 / this.cell);
    // A huge segment (off screen) would visit too many cells: such segments are rare and far.
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 4096) return;
    for (let x = cx0; x <= cx1; x += 1) for (let y = cy0; y <= cy1; y += 1) visit(`${x},${y}`);
  }

  /** True when any segment touches the rectangle. */
  hits(r: Rect): boolean {
    let hit = false;
    const seen = new Set<number>();
    this.forCells(r, (key) => {
      if (hit) return;
      for (const index of this.cells.get(key) ?? []) {
        if (seen.has(index)) continue;
        seen.add(index);
        const segment = this.segments[index];
        if (segment && segmentHitsRect(segment[0], segment[1], r)) {
          hit = true;
          return;
        }
      }
    });
    return hit;
  }
}
