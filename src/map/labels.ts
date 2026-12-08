// Stop label placement. A label hangs off its stop's marker by an offset in poster units
// (screen space: right, down). An offset of exactly [0, 0] means "place it for me": the map tries
// spots around the marker (beside the line on the side facing right, the other side, above,
// below) and takes the first one inside the map that collides with no label or marker already
// placed and crosses no route line; failing that, the first one that only crosses a line. Any other
// offset is the user's (they dragged it): it is used as is, with the document's anchor, and wins
// over automatic labels. An automatic label with no free spot is left out (counted in `hidden`);
// the selected stop's label is always shown, so it can be grabbed. A label dragged far from its
// stop gets a thin leader line back to the marker. Pure: the layer passes projection and text
// measurement in, so this runs the same in tests, on screen and in the export.

import type { LonLat } from '@/domain/geo';
import type { PosterStop, StopLabel } from '@/domain/poster';
import { fromLocal, groundToScreen, metersPerPixel, screenToGround, toLocal } from './geo-math';
import { SegmentGrid } from './segment-grid';
import type { SnappedStop } from './snap';

export type TextAnchor = StopLabel['anchor'];
export type Baseline = 'center' | 'top' | 'bottom';

/** The offset that means "automatic placement". */
export const AUTO_OFFSET: readonly [number, number] = [0, 0];

export function isAutoOffset(offset: readonly [number, number]): boolean {
  return offset[0] === 0 && offset[1] === 0;
}

export interface PlacedLabel {
  stopId: string;
  text: string;
  /** The marker's center: the label's offset starts here. */
  position: LonLat;
  /** Offset from `position` in screen pixels (right, down). */
  pixelOffset: [number, number];
  anchor: TextAnchor;
  baseline: Baseline;
  /** True when placed automatically (the document's offset is [0, 0]). */
  auto: boolean;
  /** A leader from the marker to the label, in screen pixels from `position`, or null. */
  leader: { from: [number, number]; to: [number, number] } | null;
}

export interface LabelContext {
  /** Pixels per poster unit (the poster's CSS width / 1,000). */
  pxPerUnit: number;
  /** Label text size in pixels. */
  labelSize: number;
  /** Map bearing in degrees. */
  bearing: number;
  /** The marker's diameter in pixels for a stop (0 when it has none). */
  dotSize: (stopId: string) => number;
  /** Meters per pixel at the current zoom, at a latitude. */
  metersPerPixel: (latitude: number) => number;
}

/** What collision handling needs on top of LabelContext. */
export interface CollisionContext extends LabelContext {
  /** Screen position (CSS px) of a point. */
  project: (p: LonLat) => [number, number];
  /** Width of a label's text in pixels. */
  measure: (text: string) => number;
  /** A stop whose label is always shown (the selected one). */
  forcedStopId?: string | null | undefined;
  /** The route lines on screen (CSS px): labels avoid crossing them when they can. */
  lines?: readonly (readonly (readonly [number, number])[])[] | undefined;
  /** The map's size on screen: automatic labels stay inside it. */
  bounds?: { width: number; height: number } | undefined;
}

/** A screen rectangle, CSS pixels. */
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** A unit vector in screen space, perpendicular to the line, facing right (or up if level). */
export function labelSide(tangentScreen: [number, number]): [number, number] {
  let n: [number, number] = [-tangentScreen[1], tangentScreen[0]];
  if (n[0] < 0 || (Math.abs(n[0]) < 1e-9 && n[1] > 0)) n = [-n[0], -n[1]];
  const len = Math.hypot(n[0], n[1]) || 1;
  return [n[0] / len, n[1] / len];
}

/**
 * How far the marker reaches from its center along screen direction `dir`, in pixels: half
 * the dot, plus the outermost lane's distance for an interchange capsule.
 */
function markerReach(stop: SnappedStop, dir: readonly [number, number], ctx: LabelContext): number {
  let reach = 0;
  const mpp = ctx.metersPerPixel(stop.center[1]);
  for (const lane of stop.lanes) {
    const local = toLocal(stop.center, lane.position);
    const screen = groundToScreen(local[0] / mpp, local[1] / mpp, ctx.bearing);
    reach = Math.max(reach, screen[0] * dir[0] + screen[1] * dir[1]);
  }
  return reach + ctx.dotSize(stop.stopId) / 2;
}

type Spot = Pick<PlacedLabel, 'pixelOffset' | 'anchor' | 'baseline'>;

/**
 * Where an automatic label may go, best first: beside the line on the side facing right (text
 * reading away from the line), the other side, above, below. A level line starts with above.
 */
export function candidateSpots(snapped: SnappedStop, ctx: LabelContext): Spot[] {
  const gap = ctx.labelSize * 0.45;
  const t = snapped.tangent
    ? groundToScreen(snapped.tangent[0], snapped.tangent[1], ctx.bearing)
    : ([0, -1] as [number, number]);
  const side = labelSide(t);
  const beside = (dir: [number, number], anchor: TextAnchor): Spot => {
    const d = markerReach(snapped, dir, ctx) + gap;
    return { pixelOffset: [dir[0] * d, dir[1] * d], anchor, baseline: 'center' };
  };
  const above: Spot = {
    pixelOffset: [0, -(markerReach(snapped, [0, -1], ctx) + gap * 0.6)],
    anchor: 'middle',
    baseline: 'bottom',
  };
  const below: Spot = {
    pixelOffset: [0, markerReach(snapped, [0, 1], ctx) + gap * 0.6],
    anchor: 'middle',
    baseline: 'top',
  };
  const right = beside(side, 'start');
  const left = beside([-side[0], -side[1]], 'end');
  return Math.abs(side[0]) < 0.38 ? [above, below, right, left] : [right, left, above, below];
}

/** Places one stop's label at its first spot (no collision handling), or null when hidden. */
export function placeLabel(
  stop: Pick<PosterStop, 'id' | 'label'>,
  snapped: SnappedStop,
  ctx: LabelContext,
): PlacedLabel | null {
  const { label } = stop;
  const text = label.text.trim();
  if (!label.visible || text.length === 0) return null;
  if (isAutoOffset(label.offset)) {
    const [spot] = candidateSpots(snapped, ctx);
    if (!spot) return null;
    return { stopId: stop.id, text, position: snapped.center, ...spot, auto: true, leader: null };
  }
  const offset: [number, number] = [
    label.offset[0] * ctx.pxPerUnit,
    label.offset[1] * ctx.pxPerUnit,
  ];
  return {
    stopId: stop.id,
    text,
    position: snapped.center,
    pixelOffset: offset,
    anchor: label.anchor,
    baseline: 'center',
    auto: false,
    leader: leaderFor(offset, label.anchor, ctx.dotSize(stop.id), ctx.labelSize),
  };
}

/** The screen box a label covers, from its anchor point, text width and size. */
export function labelBox(
  at: readonly [number, number],
  spot: Spot,
  width: number,
  size: number,
): Box {
  const h = size * 1.15;
  const x0 =
    spot.anchor === 'start' ? at[0] : spot.anchor === 'end' ? at[0] - width : at[0] - width / 2;
  const y0 =
    spot.baseline === 'center' ? at[1] - h / 2 : spot.baseline === 'bottom' ? at[1] - h : at[1];
  return { x0, y0, x1: x0 + width, y1: y0 + h };
}

function overlaps(a: Box, b: Box): boolean {
  return a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
}

/** The marker's screen box: around every lane point, by half the dot. */
function markerBox(stop: SnappedStop, ctx: CollisionContext): Box {
  const r = ctx.dotSize(stop.stopId) / 2;
  const points = stop.lanes.length > 0 ? stop.lanes.map((l) => l.position) : [stop.center];
  let box: Box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const p of points) {
    const [x, y] = ctx.project(p);
    box = {
      x0: Math.min(box.x0, x - r),
      y0: Math.min(box.y0, y - r),
      x1: Math.max(box.x1, x + r),
      y1: Math.max(box.y1, y + r),
    };
  }
  return box;
}

/** What placing a label needs of a stop. */
export interface LabelStop {
  id: string;
  label: StopLabel;
  routeIds: readonly string[];
}

export interface LabelLayout {
  labels: PlacedLabel[];
  /** Automatic labels left out for lack of room. */
  hidden: number;
}

/**
 * Places every visible label, avoiding collisions (see the top of the file). Order: the user's
 * labels and the forced one first, then interchanges (more routes first), then the routes' end
 * stops, then the rest in document order.
 */
export function placeLabels(
  stops: readonly LabelStop[],
  snappedById: ReadonlyMap<string, SnappedStop>,
  ctx: CollisionContext,
): LabelLayout {
  const pad = Math.max(1, ctx.labelSize * 0.12);
  const markers = new Map<string, Box>();
  for (const [id, snapped] of snappedById) {
    if (ctx.dotSize(id) > 0) markers.set(id, markerBox(snapped, ctx));
  }
  // A route's ends (its first and last stop in document order, which follows the route) are
  // the names people look for after interchanges: they go before plain stops.
  const ends = new Set<string>();
  const firstOf = new Map<string, string>();
  const lastOf = new Map<string, string>();
  for (const stop of stops) {
    for (const routeId of stop.routeIds) {
      if (!firstOf.has(routeId)) firstOf.set(routeId, stop.id);
      lastOf.set(routeId, stop.id);
    }
  }
  for (const id of [...firstOf.values(), ...lastOf.values()]) ends.add(id);
  const rank = (s: LabelStop): number =>
    !isAutoOffset(s.label.offset) || s.id === ctx.forcedStopId
      ? 1000
      : s.routeIds.length + (ends.has(s.id) ? 0.5 : 0);
  const order = stops
    .map((stop, index) => ({ stop, index }))
    .filter(
      ({ stop }) =>
        stop.label.visible && stop.label.text.trim().length > 0 && snappedById.has(stop.id),
    )
    .toSorted((a, b) => rank(b.stop) - rank(a.stop) || a.index - b.index);

  const placed: Box[] = [];
  const labels: PlacedLabel[] = [];
  let hidden = 0;
  const grid = ctx.lines && ctx.lines.length > 0 ? new SegmentGrid(ctx.lines) : null;
  const inside = (box: Box): boolean =>
    !ctx.bounds ||
    (box.x0 >= 0 && box.y0 >= 0 && box.x1 <= ctx.bounds.width && box.y1 <= ctx.bounds.height);
  const free = (box: Box, own: string): boolean => {
    for (const other of placed) if (overlaps(box, other)) return false;
    for (const [id, m] of markers) if (id !== own && overlaps(box, m)) return false;
    return true;
  };
  for (const { stop } of order) {
    const snapped = snappedById.get(stop.id);
    if (!snapped) continue;
    const text = stop.label.text.trim();
    const width = ctx.measure(text);
    const at = ctx.project(snapped.center);
    const forced = rank(stop) === 1000;
    const spots: Spot[] = isAutoOffset(stop.label.offset)
      ? candidateSpots(snapped, ctx)
      : [
          {
            pixelOffset: [
              stop.label.offset[0] * ctx.pxPerUnit,
              stop.label.offset[1] * ctx.pxPerUnit,
            ],
            anchor: stop.label.anchor,
            baseline: 'center',
          },
        ];
    const boxes = spots.map((spot) =>
      labelBox(
        [at[0] + spot.pixelOffset[0], at[1] + spot.pixelOffset[1]],
        spot,
        width,
        ctx.labelSize,
      ),
    );
    const padded = (b: Box): Box => ({
      x0: b.x0 - pad,
      y0: b.y0 - pad,
      x1: b.x1 + pad,
      y1: b.y1 + pad,
    });
    // Best: inside, clear of labels and markers, off the lines. Next: the same but on a line.
    let pick = forced ? 0 : -1;
    if (pick < 0) {
      pick = boxes.findIndex((b) => inside(b) && free(padded(b), stop.id) && !grid?.hits(b));
    }
    if (pick < 0) pick = boxes.findIndex((b) => inside(b) && free(padded(b), stop.id));
    const chosen = pick >= 0 ? spots[pick] : undefined;
    const chosenBox = pick >= 0 ? boxes[pick] : undefined;
    if (chosenBox) placed.push(chosenBox);
    if (!chosen) {
      hidden += 1;
      continue;
    }
    const auto = isAutoOffset(stop.label.offset);
    labels.push({
      stopId: stop.id,
      text,
      position: snapped.center,
      ...chosen,
      auto,
      leader: auto
        ? null
        : leaderFor(chosen.pixelOffset, chosen.anchor, ctx.dotSize(stop.id), ctx.labelSize),
    });
  }
  return { labels, hidden };
}

/**
 * A leader line for a label at `offset` px from its marker, or null when the label is close
 * enough to read as belonging to the marker (within about three text heights of its edge).
 */
export function leaderFor(
  offset: [number, number],
  anchor: TextAnchor,
  dotSize: number,
  labelSize: number,
): PlacedLabel['leader'] {
  const distance = Math.hypot(offset[0], offset[1]);
  if (distance <= dotSize / 2 + labelSize * 3) return null;
  const pad = labelSize * 0.3;
  // Where the leader meets the label: the near edge of the text, beside its anchor.
  let to: [number, number];
  if (anchor === 'start') to = [offset[0] - pad, offset[1]];
  else if (anchor === 'end') to = [offset[0] + pad, offset[1]];
  else to = [offset[0], offset[1] + (offset[1] > 0 ? -1 : 1) * (labelSize * 0.6 + pad)];
  const len = Math.hypot(to[0], to[1]);
  if (len <= dotSize / 2) return null;
  const start = (dotSize / 2 + 1) / len;
  return { from: [to[0] * start, to[1] * start], to };
}

/**
 * A placed label's offset as a hand-placed label stores it, in pixels: hand-placed labels are
 * centered on their offset vertically, while an automatic label above or below its dot hangs from
 * its bottom or top edge. Use it when an automatic label becomes the user's (a drag, a nudge), so
 * it does not jump.
 */
export function centeredOffset(
  label: Pick<PlacedLabel, 'pixelOffset' | 'baseline'>,
  labelSize: number,
): [number, number] {
  const half = labelSize / 2;
  const dy = label.baseline === 'bottom' ? -half : label.baseline === 'top' ? half : 0;
  return [label.pixelOffset[0], label.pixelOffset[1] + dy];
}

/** A point `px` screen pixels (right, down) from `origin`, as lon/lat at the current zoom. */
export function screenOffsetToLonLat(
  origin: LonLat,
  px: readonly [number, number],
  bearing: number,
  zoom: number,
): LonLat {
  const mpp = metersPerPixel(origin[1], zoom);
  const ground = screenToGround(px[0], px[1], bearing);
  return fromLocal(origin, [ground[0] * mpp, ground[1] * mpp]);
}
