// The deck.gl layers for a poster's map: routes side by side (PosterBraidLayer), with snapped stop
// markers and labels, or plain lines with the same stops and labels when braid cannot draw them
// (PosterLinesLayer). Used by the screen (PosterMap) and by the export's offscreen Deck, so both
// draw exactly the same layers. The helpers take parts of the document (not the whole poster) so
// callers can memoize precisely.

import type { Color, Layer } from '@deck.gl/core';
import type { LineCollection, RoutesInput } from 'transit-braid';
import type { BraidRoute } from 'transit-braid-deck';
import { FONTS } from '@/domain/fonts';
import {
  isStopVisible,
  type Basemap,
  type Palette,
  type Poster,
  type PosterFonts,
  type PosterStop,
  type PosterStyle,
} from '@/domain/poster';
import { canvasMeasure } from '@/poster/measure';
import { withHebrewFallback } from '@/text/fonts';
import { hexToDeck, parseColor, readableOn, type DeckColor } from './color';
import type { LabelObstacle } from './box-grid';
import type { PlacedLabel } from './labels';
import type { ResolvedDot } from './markers';
import {
  PosterBraidLayer,
  type BraidStatus,
  type LabelFrame,
  type LabelStyle,
  type LayerStop,
} from './PosterBraidLayer';
import { PosterLinesLayer } from './PosterLinesLayer';

/** The routes layer's id. Keep it stable: a new id is a new braid session (lanes may reorder). */
export const ROUTES_LAYER_ID = 'routes';
/** The plain-lines fallback's id. */
export const PLAIN_ROUTES_LAYER_ID = 'routes-plain';
/** The id of the screen's lanes drawn as they are (the export; lanes.ts). */
export const FIXED_LANES_LAYER_ID = 'routes-lanes';

const NO_OBSTACLES: readonly LabelObstacle[] = [];

/** Sizes in pixels for a poster drawn `pxPerUnit` pixels per poster unit. */
export interface PixelStyle {
  lineWidth: number;
  spacing: number;
  labelSize: number;
}

export function pixelStyle(style: PosterStyle, pxPerUnit: number): PixelStyle {
  return {
    lineWidth: Math.max(0.5, style.lineWidth * pxPerUnit),
    spacing: Math.max(0, style.lineGap * pxPerUnit),
    labelSize: style.labelSize * pxPerUnit,
  };
}

/** A stop's dot, from its own style or the poster default, with palette colors and pixel size. */
export function resolveDot(
  stop: PosterStop,
  style: PosterStyle,
  palette: Palette,
  pxPerUnit: number,
): ResolvedDot {
  const dot = stop.dot ?? style.dot;
  return {
    shape: dot.shape,
    size: dot.size * pxPerUnit,
    fill: dot.fill ?? palette.stopFill,
    stroke: dot.stroke ?? palette.stopStroke,
  };
}

/** The stops as the routes layer takes them: the visible ones (a hidden stop draws nothing). */
export function layerStops(
  stops: readonly PosterStop[],
  style: PosterStyle,
  palette: Palette,
  pxPerUnit: number,
): LayerStop[] {
  return stops.filter(isStopVisible).map((stop) => ({
    id: stop.id,
    position: stop.position,
    routeIds: stop.routeIds,
    label: stop.label,
    dot: resolveDot(stop, style, palette, pxPerUnit),
  }));
}

/** Label look: the body font, ink that reads on the map, a halo in the map's color. */
export function labelStyleFor(
  fonts: PosterFonts,
  palette: Palette,
  mapBackground: string,
  labelSize: number,
): LabelStyle {
  const { ink, paper } = palette;
  const color = readableOn(mapBackground, [ink, paper, '#ffffff', '#111111'], 4.5);
  const halo = parseColor(mapBackground) ?? { r: 255, g: 255, b: 255, a: 1 };
  const family = withHebrewFallback(FONTS[fonts.body].family);
  const weight = 600;
  return {
    fontFamily: family,
    fontWeight: weight,
    size: labelSize,
    measure: (text) => canvasMeasure(text, { family, weight, size: labelSize, tracking: 0 }),
    color: hexToDeck(color),
    halo: [halo.r, halo.g, halo.b, 235],
    leader: hexToDeck(color, 200),
  };
}

/** Street maps get a halo under the lines, in the map's color, so lines read over streets. */
export function casingFor(
  basemapKind: Basemap['kind'],
  mapBackground: string,
  px: PixelStyle,
): { color: DeckColor; width: number } | null {
  if (basemapKind === 'plain') return null;
  return {
    color: hexToDeck(mapBackground),
    width: Math.max(1, px.spacing * 0.75 + px.lineWidth * 0.12),
  };
}

/** Each route's color as deck.gl wants it, looked up by braid's feature id. */
export function routeColorLookup(
  routes: readonly Pick<Poster['routes'][number], 'id' | 'color'>[],
): (route: BraidRoute) => Color {
  const colors = new Map(routes.map((r) => [r.id, hexToDeck(r.color)] as const));
  return (route) => colors.get(String(route.id)) ?? [128, 128, 128, 255];
}

export interface PosterLayersInput {
  /** Memoized: a new object is a new braid call. */
  routes: RoutesInput;
  /** Stable while the colors are the same. */
  colorOf: (route: BraidRoute) => Color;
  /** Memoized: a new array re-snaps the stops. */
  stops: readonly LayerStop[];
  px: PixelStyle;
  pxPerUnit: number;
  /** Null until the label font has loaded. */
  labelStyle: LabelStyle | null;
  /** The document's view at the map's size: labels are placed in it (PosterBraidLayer). */
  labelFrame: LabelFrame | null;
  /**
   * Stickers and cards over the map, in CSS pixels of the label frame: automatic labels avoid
   * them. Use labelObstacles() (src/poster/label-obstacles.ts); screen and export must agree.
   */
  labelObstacles?: readonly LabelObstacle[] | undefined;
  casing: { color: DeckColor; width: number } | null;
  /** Why braid cannot draw these routes (draw plain lines instead), or null. */
  braidProblem: string | null;
  /**
   * Lanes braid already made for these routes at this scale (the screen's; lanesFor in
   * lanes.ts): drawn as they are, so the export has the screen's lanes. Null: ask braid.
   */
  lanes?: LineCollection | null | undefined;
  selectedStopId: string | null;
  /** Pickable for clicks and drags (the handlers are on the Deck); false for pictures only. */
  interactive: boolean;
  onBraidResult: ((status: BraidStatus) => void) | null;
  onLabelsHidden: ((hidden: number) => void) | null;
  /** Every drawn label, each time the labels are placed again (the editor's nudges use it). */
  onLabelsPlaced?: ((labels: readonly PlacedLabel[]) => void) | null | undefined;
  /** Labels smaller than this (CSS px) are not drawn: leave out on screen, 0 for export. */
  minLabelPx?: number | undefined;
  /** Hard-edged circle markers, for exports at a high pixel ratio (see PosterBraidLayer). */
  sharpEdges?: boolean | undefined;
}

/** The map's deck.gl layers (see the top of the file). */
export function createPosterLayers(input: PosterLayersInput): Layer[] {
  if (input.routes.features.length === 0) return [];
  const shared = {
    stops: input.stops,
    pxPerUnit: input.pxPerUnit,
    labelStyle: input.labelStyle,
    labelFrame: input.labelFrame,
    labelObstacles: input.labelObstacles ?? NO_OBSTACLES,
    casing: input.casing,
    selectedStopId: input.selectedStopId,
    onLabelsHidden: input.onLabelsHidden,
    onLabelsPlaced: input.onLabelsPlaced ?? null,
    ...(input.minLabelPx === undefined ? {} : { minLabelPx: input.minLabelPx }),
    ...(input.sharpEdges === undefined ? {} : { sharpEdges: input.sharpEdges }),
    pickable: input.interactive,
  };
  if (input.lanes && !input.braidProblem) {
    return [
      new PosterLinesLayer({
        id: FIXED_LANES_LAYER_ID,
        data: input.lanes,
        getColor: input.colorOf,
        lineWidth: input.px.lineWidth,
        spacing: input.px.spacing,
        ...shared,
      }),
    ];
  }
  if (input.braidProblem) {
    // Plain lines, unbundled, with the same stops and labels: better than an empty map.
    return [
      new PosterLinesLayer({
        id: PLAIN_ROUTES_LAYER_ID,
        data: input.routes,
        getColor: input.colorOf,
        lineWidth: input.px.lineWidth,
        ...shared,
      }),
    ];
  }
  return [
    new PosterBraidLayer({
      id: ROUTES_LAYER_ID,
      data: input.routes,
      getColor: input.colorOf,
      lineWidth: input.px.lineWidth,
      spacing: input.px.spacing,
      onBraidResult: input.onBraidResult,
      ...shared,
    }),
  ];
}

/** True when a deck.gl error came from braid itself (not one of our sublayers, not the fallback). */
export function isBraidError(layer: { id: string } | null | undefined): boolean {
  return layer?.id === ROUTES_LAYER_ID;
}
