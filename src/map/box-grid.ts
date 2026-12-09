// Screen rectangles for label placement: a uniform grid to ask "does this box touch any placed
// label or marker?" in about constant time (hundreds of stops, eight spots each), and obstacles
// (stickers, cards over the map) that may be turned.

/** A screen rectangle, CSS pixels. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function boxesOverlap(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/** A box grown by `by` pixels on every side. */
export function inflate(b: Box, by: number): Box {
  return { x0: b.x0 - by, y0: b.y0 - by, x1: b.x1 + by, y1: b.y1 + by };
}

/** Boxes in a grid of square cells, each tagged with an owner id. */
export class BoxGrid {
  private readonly cells = new Map<number, { box: Box; owner: string }[]>();

  constructor(private readonly cell = 48) {}

  /** A cell key: rows and columns packed in one number (maps up to ±1,000,000 px). */
  private key(cx: number, cy: number): number {
    return (cx + 32768) * 65536 + (cy + 32768);
  }

  private range(b: Box): [number, number, number, number] | null {
    const cx0 = Math.floor(b.x0 / this.cell);
    const cx1 = Math.floor(b.x1 / this.cell);
    const cy0 = Math.floor(b.y0 / this.cell);
    const cy1 = Math.floor(b.y1 / this.cell);
    // Far off screen or huge (a mistake): such boxes cannot matter to a label on the map.
    if (!Number.isFinite(cx0 + cx1 + cy0 + cy1)) return null;
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 4096) return null;
    return [cx0, cx1, cy0, cy1];
  }

  add(box: Box, owner = ''): void {
    const r = this.range(box);
    if (!r) return;
    const entry = { box, owner };
    for (let x = r[0]; x <= r[1]; x += 1) {
      for (let y = r[2]; y <= r[3]; y += 1) {
        const k = this.key(x, y);
        const list = this.cells.get(k);
        if (list) list.push(entry);
        else this.cells.set(k, [entry]);
      }
    }
  }

  /** True when `box` overlaps any added box not owned by `except`. */
  hits(box: Box, except?: string): boolean {
    const r = this.range(box);
    if (!r) return false;
    for (let x = r[0]; x <= r[1]; x += 1) {
      for (let y = r[2]; y <= r[3]; y += 1) {
        for (const e of this.cells.get(this.key(x, y)) ?? []) {
          if (except !== undefined && e.owner === except) continue;
          if (boxesOverlap(box, e.box)) return true;
        }
      }
    }
    return false;
  }
}

/**
 * Something on the map labels must not cover: a sticker or a card painted over the map. A
 * rectangle centered at (cx, cy), `halfWidth` × `halfHeight`, turned `rotation` degrees
 * clockwise, in CSS pixels of the map (the label frame).
 */
export interface LabelObstacle {
  cx: number;
  cy: number;
  halfWidth: number;
  halfHeight: number;
  rotation: number;
}

/** The obstacle's axis-aligned bounds. */
export function obstacleBounds(o: LabelObstacle): Box {
  const r = (o.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(r));
  const s = Math.abs(Math.sin(r));
  const hw = o.halfWidth * c + o.halfHeight * s;
  const hh = o.halfWidth * s + o.halfHeight * c;
  return { x0: o.cx - hw, y0: o.cy - hh, x1: o.cx + hw, y1: o.cy + hh };
}

/** True when an axis-aligned box and a turned rectangle overlap (separating axes). */
export function hitsObstacle(b: Box, o: LabelObstacle): boolean {
  if (!boxesOverlap(b, obstacleBounds(o))) return false;
  const r = (o.rotation * Math.PI) / 180;
  const ux: [number, number] = [Math.cos(r), Math.sin(r)];
  const uy: [number, number] = [-Math.sin(r), Math.cos(r)];
  // The box's corners projected on the obstacle's own axes.
  const corners: [number, number][] = [
    [b.x0 - o.cx, b.y0 - o.cy],
    [b.x1 - o.cx, b.y0 - o.cy],
    [b.x0 - o.cx, b.y1 - o.cy],
    [b.x1 - o.cx, b.y1 - o.cy],
  ];
  for (const [axis, half] of [
    [ux, o.halfWidth],
    [uy, o.halfHeight],
  ] as const) {
    let lo = Infinity;
    let hi = -Infinity;
    for (const [x, y] of corners) {
      const d = x * axis[0] + y * axis[1];
      lo = Math.min(lo, d);
      hi = Math.max(hi, d);
    }
    if (hi <= -half || lo >= half) return false;
  }
  return true;
}
