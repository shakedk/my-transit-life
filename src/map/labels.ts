// Stop label placement. A label hangs off its stop's marker by an offset in poster units
// (screen space: right, down). An offset of exactly [0, 0] means "place it for me": the map tries
// spots around the marker (beside the line on the side facing right, the other side, above,
// below, then the four corners) and takes the first one inside the map that covers no label,
// marker or obstacle (stickers, cards over the map) and keeps clear of every route line (the
// line's drawn width, not just its center); failing that, the first one whose only fault is
// touching a line. Any other offset is the user's (they dragged it): it is used as is, with the
// document's anchor, and wins over automatic labels. An automatic label with no free spot is left
// out (counted in `hidden`, for stops on the map only); the selected stop's label is always
// shown, so it can be grabbed. A label dragged far from its stop gets a thin leader line back to
// the marker. Pure: the layer passes projection and text measurement in, so this runs the same
// in tests, on screen and in the export. Spatial grids keep it fast for hundreds of stops.
// Right-to-left labels (Hebrew, Arabic) try the left side before the right (candidateSpots).

import type { LonLat } from '@/domain/geo';
import type { PosterStop, StopLabel } from '@/domain/poster';
import { isRtlText } from '@/text/bidi';
import {
  BoxGrid,
  hitsObstacle,
  inflate,
  obstacleBounds,
  type Box,
  type LabelObstacle,
} from './box-grid';
import { fromLocal, groundToScreen, metersPerPixel, screenToGround, toLocal } from './geo-math';
import { SegmentGrid } from './segment-grid';
import type { SnappedStop } from './snap';

export type { Box, LabelObstacle } from './box-grid';

export type TextAnchor = StopLabel['anchor'];
export type Baseline = 'center' | 'top' | 'bottom';

/**
 * On screen, labels smaller than this many CSS pixels are too small to read. Thumbnails do not
 * draw them; the editor draws them down to MIN_EDITOR_LABEL_PX (so they can still be grabbed)
 * and says they are too small. The export sets `minLabelPx` to 0: it prints them full size.
 * (Here, in a module with no deck.gl, so the editor can read it without loading the map.)
 */
export const MIN_LABEL_PX = 4.5;
/** The editor draws labels down to this size, as a grey hint of where they are. */
export const MIN_EDITOR_LABEL_PX = 2;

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
  /**
   * The route lines' drawn width in pixels, casing included: labels keep clear of half of it
   * around every line (and of their own line, even at a stop without a dot). Default 0.
   */
  lineWidth?: number | undefined;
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
  /** Stickers and cards over the map (CSS px): automatic labels never go under them. */
  obstacles?: readonly LabelObstacle[] | undefined;
}

/** A unit vector in screen space, perpendicular to the line, facing right (or up if level). */
export function labelSide(tangentScreen: readonly [number, number]): [number, number] {
  let n: [number, number] = [-tangentScreen[1], tangentScreen[0]];
  if (n[0] < 0 || (Math.abs(n[0]) < 1e-9 && n[1] > 0)) n = [-n[0], -n[1]];
  const len = Math.hypot(n[0], n[1]) || 1;
  return [n[0] / len, n[1] / len];
}

/**
 * How far the marker reaches from its center along screen direction `dir`, in pixels: half
 * the dot, plus the outermost lane's distance for an interchange capsule; never less than half
 * the line, so a label clears its own line at a stop without a dot.
 */
function markerReach(stop: SnappedStop, dir: readonly [number, number], ctx: LabelContext): number {
  let reach = 0;
  const mpp = ctx.metersPerPixel(stop.center[1]);
  for (const lane of stop.lanes) {
    const local = toLocal(stop.center, lane.position);
    const screen = groundToScreen(local[0] / mpp, local[1] / mpp, ctx.bearing);
    reach = Math.max(reach, screen[0] * dir[0] + screen[1] * dir[1]);
  }
  return reach + Math.max(ctx.dotSize(stop.stopId), ctx.lineWidth ?? 0) / 2;
}

type Spot = Pick<PlacedLabel, 'pixelOffset' | 'anchor' | 'baseline'>;

const DIAGONAL = Math.SQRT1_2;

/**
 * Where an automatic label may go, best first: beside the line on the side facing right (text
 * reading away from the line), the other side, above, below (a level line starts with above),
 * then the four corners, for crowded stretches where the straight spots are taken. A
 * right-to-left label (`rtl`: Hebrew, Arabic) starts on the left instead, so it too reads away
 * from the line: left, right, above, below, and the left corners first.
 */
export function candidateSpots(snapped: SnappedStop, ctx: LabelContext, rtl = false): Spot[] {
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
  const corner = (sx: 1 | -1, sy: 1 | -1): Spot => {
    const dir: [number, number] = [sx * DIAGONAL, sy * DIAGONAL];
    const d = markerReach(snapped, dir, ctx) + gap * 0.5;
    return {
      pixelOffset: [dir[0] * d, dir[1] * d],
      anchor: sx > 0 ? 'start' : 'end',
      baseline: sy < 0 ? 'bottom' : 'top',
    };
  };
  const right = beside(side, 'start');
  const left = beside([-side[0], -side[1]], 'end');
  const besides = rtl ? [left, right] : [right, left];
  // Corners on the preferred side first.
  const facingRight = side[0] >= 0;
  const corners = (rtl ? !facingRight : facingRight)
    ? [corner(1, -1), corner(1, 1), corner(-1, -1), corner(-1, 1)]
    : [corner(-1, -1), corner(-1, 1), corner(1, -1), corner(1, 1)];
  return Math.abs(side[0]) < 0.38
    ? [above, below, ...besides, ...corners]
    : [...besides, above, below, ...corners];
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
    const [spot] = candidateSpots(snapped, ctx, isRtlText(text));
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
  /** Automatic labels of stops on the map left out for lack of room. */
  hidden: number;
}

/**
 * Places every visible label, avoiding collisions (see the top of the file). Order: the user's
 * labels and the forced one first, then interchanges (more routes first), then the routes' end
 * stops, then the rest in document order. Stops outside the map (bounds) are skipped and not
 * counted as hidden.
 */
export function placeLabels(
  stops: readonly LabelStop[],
  snappedById: ReadonlyMap<string, SnappedStop>,
  ctx: CollisionContext,
): LabelLayout {
  const pad = Math.max(1, ctx.labelSize * 0.12);
  // Cells about two text lines tall: a label checks a handful of cells.
  const cell = Math.max(16, ctx.labelSize * 2.5);
  const placedGrid = new BoxGrid(cell);
  const markerGrid = new BoxGrid(cell);
  for (const [id, snapped] of snappedById) {
    if (ctx.dotSize(id) > 0) markerGrid.add(markerBox(snapped, ctx), id);
  }
  const obstacles = (ctx.obstacles ?? []).map((o) => ({ o, bounds: obstacleBounds(o) }));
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

  const labels: PlacedLabel[] = [];
  let hidden = 0;
  const grid = ctx.lines && ctx.lines.length > 0 ? new SegmentGrid(ctx.lines) : null;
  // Lines are drawn `lineWidth` wide (casing included): a label keeps clear of their edges.
  const lineClearance = (ctx.lineWidth ?? 0) / 2 + 1;
  const bounds = ctx.bounds;
  const inside = (box: Box): boolean =>
    !bounds || (box.x0 >= 0 && box.y0 >= 0 && box.x1 <= bounds.width && box.y1 <= bounds.height);
  const onMap = (at: readonly [number, number]): boolean =>
    !bounds || (at[0] >= 0 && at[1] >= 0 && at[0] <= bounds.width && at[1] <= bounds.height);
  const free = (box: Box, own: string): boolean => {
    const padded = inflate(box, pad);
    if (placedGrid.hits(padded) || markerGrid.hits(padded, own)) return false;
    for (const { o, bounds: b } of obstacles) {
      if (padded.x0 < b.x1 && b.x0 < padded.x1 && padded.y0 < b.y1 && b.y0 < padded.y1) {
        if (hitsObstacle(padded, o)) return false;
      }
    }
    return true;
  };
  const offLines = (box: Box): boolean => !grid?.hits(inflate(box, lineClearance));

  for (const { stop } of order) {
    const snapped = snappedById.get(stop.id);
    if (!snapped) continue;
    const at = ctx.project(snapped.center);
    const forced = rank(stop) === 1000;
    // A stop off the map has no label to show (and none to count as hidden).
    if (!forced && !onMap(at)) continue;
    const text = stop.label.text.trim();
    const width = ctx.measure(text);
    const auto = isAutoOffset(stop.label.offset);
    const spots: Spot[] = auto
      ? candidateSpots(snapped, ctx, isRtlText(text))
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
    // Best: inside, clear of labels, markers and obstacles, off the lines. Next: the same but
    // touching a line.
    let pick = forced ? 0 : -1;
    let touching = -1;
    for (let i = 0; pick < 0 && i < boxes.length; i += 1) {
      const b = boxes[i];
      if (!b || !inside(b) || !free(b, stop.id)) continue;
      if (offLines(b)) pick = i;
      else if (touching < 0) touching = i;
    }
    if (pick < 0) pick = touching;
    const chosen = pick >= 0 ? spots[pick] : undefined;
    const chosenBox = pick >= 0 ? boxes[pick] : undefined;
    if (!chosen || !chosenBox) {
      hidden += 1;
      continue;
    }
    placedGrid.add(chosenBox, stop.id);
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
