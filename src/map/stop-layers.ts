// What both route layers draw on top of their lines: an optional casing under the lines, stop
// markers snapped to the lines (snap.ts, markers.ts), the selection ring, and stop labels with
// leader lines (labels.ts) in the poster's body font. PosterBraidLayer feeds it braid's shifted
// lanes; PosterLinesLayer (braid's fallback) the plain route lines. Labels, picking and drags
// work the same on both.

import {
  WebMercatorViewport,
  type Color,
  type DefaultProps,
  type Layer,
  type PickingInfo,
  type Viewport,
} from '@deck.gl/core';
import { PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { LonLat } from '@/domain/geo';
import type { PosterStop } from '@/domain/poster';
import type { LabelObstacle } from './box-grid';
import type { DeckColor } from './color';
import { metersPerPixel, type Position } from './geo-math';
import { sdfTextSettings } from './label-text';
import { placeLabels, screenOffsetToLonLat, type PlacedLabel } from './labels';
import {
  buildMarkers,
  type CircleMarker,
  type Markers,
  type PathMarker,
  type ResolvedDot,
} from './markers';
import { snapStops, type SnappedStop } from './snap';

/** A stop as the layer needs it: the document's stop plus its dot resolved to pixels. */
export interface LayerStop {
  id: string;
  position: LonLat;
  routeIds: readonly string[];
  label: PosterStop['label'];
  dot: ResolvedDot | null;
}

export interface LabelStyle {
  fontFamily: string;
  fontWeight: number;
  /** Text size in pixels. Labels smaller than `minLabelPx` are not drawn (thumbnails). */
  size: number;
  /** Width of a label's text in pixels, in this font (for collision handling). */
  measure: (text: string) => number;
  color: DeckColor;
  /** Halo around the letters (the map's background color). */
  halo: DeckColor;
  /** Leader line color. */
  leader: DeckColor;
}

/** A map view to place labels in (see StopLayersProps.labelFrame). */
export interface LabelFrame {
  longitude: number;
  latitude: number;
  zoom: number;
  bearing: number;
  width: number;
  height: number;
}

/**
 * On screen, labels smaller than this many CSS pixels are too small to read. Thumbnails do not
 * draw them; the editor draws them down to MIN_EDITOR_LABEL_PX (so they can still be grabbed)
 * and says they are too small. The export sets `minLabelPx` to 0: it prints them full size.
 */
export const MIN_LABEL_PX = 4.5;
/** The editor draws labels down to this size, as a grey hint of where they are. */
export const MIN_EDITOR_LABEL_PX = 2;

export interface StopLayersProps {
  /** The stops, memoized by the caller (a new array re-snaps the stops that changed). */
  stops: readonly LayerStop[];
  /** Pixels per poster unit (label offsets are in poster units). */
  pxPerUnit: number;
  /** Null hides the labels (for example until the fonts have loaded). */
  labelStyle: LabelStyle | null;
  /** A halo under the lines, `width` pixels wider on each side, or null. */
  casing: { color: DeckColor; width: number } | null;
  /**
   * The view labels are placed in: the document's view at the map's size (a deck.gl map view
   * state plus width and height). Placement depends on it alone, not on the current pan or on an
   * export tile, so the screen and every tile of an export agree. Null: the current viewport.
   */
  labelFrame: LabelFrame | null;
  /** Stickers and cards over the map, in the label frame's CSS pixels: labels avoid them. */
  labelObstacles: readonly LabelObstacle[];
  /** The selected stop, ringed. */
  selectedStopId: string | null;
  /** Called when the number of automatic labels left out for lack of room changes. */
  onLabelsHidden: ((hidden: number) => void) | null;
  /** Called with every drawn label each time the labels are placed again. */
  onLabelsPlaced: ((labels: readonly PlacedLabel[]) => void) | null;
  /** Labels smaller than this (CSS px) are not drawn; MIN_LABEL_PX on screen, 0 for export. */
  minLabelPx: number;
  /**
   * Hard-edged circle markers (no 1-CSS-px blur): for exports at a high pixel ratio, where
   * deck.gl's anti-aliasing band would be several device pixels wide.
   */
  sharpEdges: boolean;
}

export const stopLayersDefaultProps: DefaultProps<StopLayersProps> = {
  stops: { type: 'object', value: [] },
  pxPerUnit: { type: 'number', value: 1 },
  labelStyle: { type: 'object', value: null },
  casing: { type: 'object', value: null },
  labelFrame: { type: 'object', value: null },
  labelObstacles: { type: 'object', value: [] },
  selectedStopId: { type: 'object', value: null },
  onLabelsHidden: { type: 'function', value: null, optional: true },
  onLabelsPlaced: { type: 'function', value: null, optional: true },
  minLabelPx: { type: 'number', value: MIN_LABEL_PX },
  sharpEdges: { type: 'boolean', value: false },
};

/** Sublayer id suffixes, so event handlers can tell what was picked. */
export const SUBLAYER = {
  lines: 'lines',
  casing: 'casing',
  strokes: 'stop-strokes',
  fills: 'stop-fills',
  circles: 'stop-circles',
  labels: 'labels',
  leaders: 'leaders',
  selection: 'selection',
} as const;

/** What a picked object is: a route line, a stop marker or a label. */
export type PickedKind =
  | { kind: 'route'; id: string }
  | { kind: 'stop'; id: string }
  | { kind: 'label'; id: string };

/** The label a picking result points at (its stop, offset and anchor), or null. */
export function placedLabelOf(info: PickingInfo): PlacedLabel | null {
  const object: unknown = info.object;
  if (typeof object !== 'object' || object === null) return null;
  if (!(info.sourceLayer?.id ?? '').endsWith(`-${SUBLAYER.labels}`)) return null;
  if (!('pixelOffset' in object) || !('anchor' in object) || !('stopId' in object)) return null;
  const { pixelOffset, anchor, stopId } = object;
  if (!Array.isArray(pixelOffset) || typeof stopId !== 'string') return null;
  const [x, y] = pixelOffset;
  if (typeof x !== 'number' || typeof y !== 'number') return null;
  if (anchor !== 'start' && anchor !== 'middle' && anchor !== 'end') return null;
  const baseline = 'baseline' in object ? object.baseline : 'center';
  return {
    stopId,
    pixelOffset: [x, y],
    anchor,
    text: '',
    position: [0, 0],
    baseline: baseline === 'top' || baseline === 'bottom' ? baseline : 'center',
    auto: false,
    leader: null,
  };
}

/** Reads a picking result from the route layers (null for anything not selectable). */
export function pickedKind(info: PickingInfo): PickedKind | null {
  const source = info.sourceLayer?.id ?? '';
  const object: unknown = info.object;
  if (typeof object !== 'object' || object === null) return null;
  if (source.endsWith(`-${SUBLAYER.lines}`) && 'id' in object) {
    return { kind: 'route', id: String(object.id) };
  }
  if (!('stopId' in object) || typeof object.stopId !== 'string') return null;
  if (source.endsWith(`-${SUBLAYER.labels}`)) return { kind: 'label', id: object.stopId };
  return { kind: 'stop', id: object.stopId };
}

/** A tiny memo: recompute only when one of the keys changed (by reference or value). */
class Memo<T> {
  private keys: readonly unknown[] | null = null;
  private value: T | null = null;
  get(keys: readonly unknown[], compute: () => T): T {
    const same =
      this.keys !== null &&
      this.keys.length === keys.length &&
      this.keys.every((k, i) => k === keys[i]);
    if (!same || this.value === null) {
      this.value = compute();
      this.keys = keys;
    }
    return this.value;
  }
}

/** A drawn line: a route's id and its coordinates (braid's lane, or the plain line). */
export interface DrawnLine {
  id: string | number;
  geometry: { coordinates: readonly Position[] };
}

/** What the owning layer hands over each render. */
export interface StopLayersHost {
  viewport: Viewport;
  /** Device pixels per CSS pixel the layer draws at. */
  pixelRatio: number;
  /** The owner's getSubLayerProps (protected in deck.gl, so the owner passes it). */
  sub: (id: string, pickable?: boolean) => Record<string, unknown>;
  props: StopLayersProps;
  /** The lines' width and the gap between lanes, in pixels. */
  lineWidth: number;
  spacing: number;
}

const rounded = (list: PathMarker[]): PathMarker[] => list.filter((m) => m.rounded);
const square = (list: PathMarker[]): PathMarker[] => list.filter((m) => !m.rounded);

/** Draws the stops and labels over some lines, remembering work between frames. */
export class StopLayers {
  private snapLines: readonly DrawnLine[] | null = null;
  private snapZoom = Number.NaN;
  /** The last snap of each stop object, valid for `snapLines` (a drag re-snaps one stop). */
  private snapCache = new WeakMap<LayerStop, SnappedStop>();
  private snapStopsRef: readonly LayerStop[] | null = null;
  private snapResult: { snapped: SnappedStop[]; byId: Map<string, SnappedStop> } = {
    snapped: [],
    byId: new Map(),
  };
  private markersMemo = new Memo<Markers>();
  private labelsMemo = new Memo<{ placed: PlacedLabel[]; hidden: number }>();
  private leadersMemo = new Memo<{ stopId: string; path: LonLat[] }[]>();
  private dotsMemo = new Memo<Map<string, ResolvedDot | null>>();
  private reportedHidden = -1;
  private reportedPlaced: readonly PlacedLabel[] | null = null;

  /** Snapping is redone only for new lines, or for the stops that changed. */
  private snap(host: StopLayersHost, lines: readonly DrawnLine[]) {
    const { stops } = host.props;
    if (this.snapLines === lines && this.snapStopsRef === stops) return this.snapResult;
    const zoom = host.viewport.zoom;
    if (this.snapLines !== lines || this.snapZoom !== zoom) {
      this.snapCache = new WeakMap();
      this.snapLines = lines;
      this.snapZoom = zoom;
    }
    const viewport = host.viewport;
    const lat = 'latitude' in viewport ? Number(viewport.latitude) : 0;
    // Lanes may sit several line pitches away from a stop at low zoom: allow up to 8 pitches.
    const maxDistance =
      80 + (host.lineWidth + host.spacing) * 8 * metersPerPixel(lat, viewport.zoom);
    const todo = stops.filter((s) => !this.snapCache.has(s));
    if (todo.length > 0) {
      const lanes = lines.map((f) => ({ id: f.id, coordinates: f.geometry.coordinates }));
      const fresh = snapStops(lanes, todo, maxDistance);
      todo.forEach((stop, i) => {
        const s = fresh[i];
        if (s) this.snapCache.set(stop, s);
      });
    }
    const snapped: SnappedStop[] = [];
    for (const stop of stops) {
      const s = this.snapCache.get(stop);
      if (s) snapped.push(s);
    }
    this.snapStopsRef = stops;
    this.snapResult = { snapped, byId: new Map(snapped.map((s) => [s.stopId, s])) };
    return this.snapResult;
  }

  /** The layers over `lines` (drawn by the owner as `lineLayers`, put above the casing). */
  render(host: StopLayersHost, lines: readonly DrawnLine[], lineLayers: Layer[]): Layer[] {
    const { stops, labelStyle, casing, selectedStopId } = host.props;
    const { lineWidth, spacing } = host;
    const zoom = host.viewport.zoom;
    const { snapped, byId } = this.snap(host, lines);
    const dots = this.dotsMemo.get([stops], () => new Map(stops.map((s) => [s.id, s.dot])));
    const markers = this.markersMemo.get([snapped, dots, zoom, lineWidth, spacing], () =>
      buildMarkers(snapped, (id) => dots.get(id) ?? null, zoom, lineWidth, spacing),
    );
    const layers: Layer[] = [];
    if (casing) {
      layers.push(
        new PathLayer({
          ...host.sub(SUBLAYER.casing, false),
          data: lines,
          getPath: (f: DrawnLine) =>
            f.geometry.coordinates.map((p) => [p[0] ?? 0, p[1] ?? 0] as [number, number]),
          getColor: casing.color,
          getWidth: lineWidth + 2 * casing.width,
          widthUnits: 'pixels',
          capRounded: true,
          jointRounded: true,
        }),
      );
    }
    layers.push(...lineLayers);
    layers.push(...this.markerLayers(host, markers));
    if (selectedStopId) {
      const stop = byId.get(selectedStopId);
      const dot = dots.get(selectedStopId);
      if (stop) {
        layers.push(
          new ScatterplotLayer({
            ...host.sub(SUBLAYER.selection, false),
            data: [stop],
            getPosition: (s: SnappedStop) => s.center,
            getRadius: (dot?.size ?? 10) / 2 + Math.max(4, lineWidth),
            radiusUnits: 'pixels',
            filled: false,
            stroked: true,
            getLineColor: [11, 92, 173, 255],
            getLineWidth: 2,
            lineWidthUnits: 'pixels',
          }),
        );
      }
    }
    if (labelStyle && labelStyle.size >= host.props.minLabelPx) {
      layers.push(...this.labelLayers(host, lines, byId, labelStyle));
    } else if (this.reportedHidden !== 0) {
      this.reportedHidden = 0;
      host.props.onLabelsHidden?.(0);
    }
    return layers;
  }

  private markerLayers(host: StopLayersHost, markers: Markers): Layer[] {
    const path = (id: string, data: PathMarker[]): Layer =>
      new PathLayer({
        ...host.sub(id),
        data,
        getPath: (m: PathMarker) => m.path,
        getColor: (m: PathMarker) => m.color,
        getWidth: (m: PathMarker) => m.width,
        widthUnits: 'pixels',
        // Each marker sets its own caps: draw rounded and square ones in separate passes.
        capRounded: data.length > 0 && data.every((m) => m.rounded),
        jointRounded: true,
      });
    return [
      path(`${SUBLAYER.strokes}-round`, rounded(markers.strokes)),
      path(`${SUBLAYER.strokes}-square`, square(markers.strokes)),
      path(`${SUBLAYER.fills}-round`, rounded(markers.fills)),
      path(`${SUBLAYER.fills}-square`, square(markers.fills)),
      new ScatterplotLayer({
        ...host.sub(SUBLAYER.circles),
        data: markers.circles,
        getPosition: (m: CircleMarker) => m.position,
        getRadius: (m: CircleMarker) => m.radius,
        getFillColor: (m: CircleMarker) => m.fill,
        getLineColor: (m: CircleMarker) => m.stroke,
        getLineWidth: (m: CircleMarker) => m.strokeWidth,
        radiusUnits: 'pixels',
        lineWidthUnits: 'pixels',
        stroked: true,
        filled: true,
        antialiasing: !host.props.sharpEdges,
      }),
    ];
  }

  private labelLayers(
    host: StopLayersHost,
    lines: readonly DrawnLine[],
    byId: ReadonlyMap<string, SnappedStop>,
    style: LabelStyle,
  ): Layer[] {
    const {
      stops,
      pxPerUnit,
      selectedStopId,
      labelFrame: frame,
      labelObstacles,
      casing,
    } = host.props;
    const viewport = host.viewport;
    const zoom = viewport.zoom;
    const bearing = 'bearing' in viewport ? Number(viewport.bearing) : 0;
    const { placed, hidden } = this.labelsMemo.get(
      [
        stops,
        byId,
        style,
        pxPerUnit,
        frame ?? zoom,
        frame ? 0 : bearing,
        selectedStopId,
        lines,
        labelObstacles,
        casing,
        host.lineWidth,
      ],
      () => {
        // Place in the document's frame (or, without one, the current viewport).
        const reference = frame ? new WebMercatorViewport(frame) : viewport;
        const placeZoom = frame ? frame.zoom : zoom;
        const placeBearing = frame ? frame.bearing : bearing;
        const project = (p: readonly number[]): [number, number] => {
          const [x = 0, y = 0] = reference.project([p[0] ?? 0, p[1] ?? 0]);
          return [x, y];
        };
        const dotSize = new Map(stops.map((s) => [s.id, markerSpan(s.dot, host.lineWidth)]));
        const layout = placeLabels(stops, byId, {
          pxPerUnit,
          labelSize: style.size,
          bearing: placeBearing,
          dotSize: (id: string) => dotSize.get(id) ?? 0,
          metersPerPixel: (lat: number) => metersPerPixel(lat, placeZoom),
          lineWidth: host.lineWidth + 2 * (casing?.width ?? 0),
          project,
          measure: style.measure,
          forcedStopId: selectedStopId,
          lines: lines.map((f) => f.geometry.coordinates.map(project)),
          bounds: { width: reference.width, height: reference.height },
          obstacles: labelObstacles,
        });
        return { placed: layout.labels, hidden: layout.hidden };
      },
    );
    // Leaders in the current view (labels keep their pixel offsets while the map zooms, so the
    // leaders are worked out at the current zoom, or they would come loose mid-gesture).
    const leaders = this.leadersMemo.get([placed, zoom, bearing], () => {
      const out: { stopId: string; path: LonLat[] }[] = [];
      for (const l of placed) {
        if (!l.leader) continue;
        out.push({
          stopId: l.stopId,
          path: [
            screenOffsetToLonLat(l.position, l.leader.from, bearing, zoom),
            screenOffsetToLonLat(l.position, l.leader.to, bearing, zoom),
          ],
        });
      }
      return out;
    });
    if (hidden !== this.reportedHidden) {
      this.reportedHidden = hidden;
      host.props.onLabelsHidden?.(hidden);
    }
    if (placed !== this.reportedPlaced) {
      this.reportedPlaced = placed;
      host.props.onLabelsPlaced?.(placed);
    }
    const color: Color = style.color;
    return [
      new PathLayer({
        ...host.sub(SUBLAYER.leaders, false),
        data: leaders,
        getPath: (l: { path: LonLat[] }) => l.path,
        getColor: style.leader,
        getWidth: Math.max(0.75, style.size * 0.08),
        widthUnits: 'pixels',
        capRounded: true,
      }),
      new TextLayer({
        ...host.sub(SUBLAYER.labels),
        data: placed,
        getPosition: (l: PlacedLabel) => l.position,
        getText: (l: PlacedLabel) => l.text,
        getPixelOffset: (l: PlacedLabel) => l.pixelOffset,
        getTextAnchor: (l: PlacedLabel) => l.anchor,
        getAlignmentBaseline: (l: PlacedLabel) => l.baseline,
        getColor: color,
        getSize: style.size,
        sizeUnits: 'pixels',
        fontFamily: style.fontFamily,
        fontWeight: style.fontWeight,
        characterSet: 'auto',
        // An atlas near the drawn size, with smoothing and halo for it (label-text.ts).
        ...sdfTextSettings(style.size, host.pixelRatio),
        outlineColor: style.halo,
      }),
    ];
  }
}

/**
 * How wide a stop's marker is across its line, in pixels, for label collisions: the dot's
 * diameter, or a bar's full length (it reaches past the line on both sides).
 */
export function markerSpan(dot: ResolvedDot | null, lineWidth: number): number {
  if (!dot || dot.shape === 'none') return 0;
  if (dot.shape === 'bar') return lineWidth + dot.size * 0.7;
  return dot.size;
}

/**
 * Device pixels per CSS pixel a layer draws at: the Deck's `useDevicePixels` (a number for the
 * export's offscreen Deck), else the screen's. Read from the props rather than the canvas, which
 * may not be sized yet on the first frames (the labels would keep blurry settings).
 */
export function deckPixelRatio(setting: unknown): number {
  if (typeof setting === 'number' && Number.isFinite(setting) && setting > 0) return setting;
  if (setting === false) return 1;
  const screen = globalThis.devicePixelRatio;
  return typeof screen === 'number' && Number.isFinite(screen) && screen > 0 ? screen : 1;
}
