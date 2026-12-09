// BraidLayer, extended for posters (braid report §4). transit-braid-deck's BraidLayer draws the
// routes side by side and a fixed dark bar per station; it has no result callback. This subclass
// reads `state.result` (the shifted lines) to draw everything that must sit on the lanes:
//   - an optional casing under the lines (a halo in the map's color, for street basemaps);
//   - stop markers snapped to the lanes (snap.ts, markers.ts), replacing braid's station bars;
//   - stop labels and leader lines (labels.ts), in the poster's body font.
// It also makes `isLoaded` wait for braid's answer, so an export can wait for finished lines.
// Pin transit-braid-deck exactly: `state.result`, `busy` and `timer` are public in its types but
// not documented as stable (0.x).

import {
  WebMercatorViewport,
  type Color,
  type DefaultProps,
  type Layer,
  type PickingInfo,
} from '@deck.gl/core';
import { PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { SideBySideResult } from 'transit-braid';
import { BraidLayer, type BraidLayerProps } from 'transit-braid-deck';
import type { LonLat } from '@/domain/geo';
import type { PosterStop } from '@/domain/poster';
import type { DeckColor } from './color';
import { metersPerPixel } from './geo-math';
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
  /** Text size in pixels. Labels smaller than MIN_LABEL_PX are not drawn (thumbnails). */
  size: number;
  /** Width of a label's text in pixels, in this font (for collision handling). */
  measure: (text: string) => number;
  color: DeckColor;
  /** Halo around the letters (the map's background color). */
  halo: DeckColor;
  /** Leader line color. */
  leader: DeckColor;
}

/** A map view to place labels in (see PosterBraidOwnProps.labelFrame). */
export interface LabelFrame {
  longitude: number;
  latitude: number;
  zoom: number;
  bearing: number;
  width: number;
  height: number;
}

/** What the layer reports after each braid answer (for tests, status and export). */
export interface BraidStatus {
  lines: number;
  dropped: readonly (string | number)[];
}

/** On screen, labels smaller than this many CSS pixels are unreadable (thumbnails) and are not
 * drawn. The export sets `minLabelPx` to 0: it raises the pixel ratio instead of the CSS size. */
export const MIN_LABEL_PX = 4.5;

export interface PosterBraidOwnProps {
  /** The stops, memoized by the caller (a new array re-snaps every stop). */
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
  /** The selected stop, ringed. */
  selectedStopId: string | null;
  /** Called after each new braid result is drawn. */
  onBraidResult: ((status: BraidStatus) => void) | null;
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

export type PosterBraidLayerProps = BraidLayerProps & Partial<PosterBraidOwnProps>;

const defaultProps: DefaultProps<PosterBraidOwnProps> = {
  stops: { type: 'object', value: [] },
  pxPerUnit: { type: 'number', value: 1 },
  labelStyle: { type: 'object', value: null },
  casing: { type: 'object', value: null },
  labelFrame: { type: 'object', value: null },
  selectedStopId: { type: 'object', value: null },
  onBraidResult: { type: 'function', value: null, optional: true },
  onLabelsHidden: { type: 'function', value: null, optional: true },
  onLabelsPlaced: { type: 'function', value: null, optional: true },
  minLabelPx: { type: 'number', value: MIN_LABEL_PX },
  sharpEdges: { type: 'boolean', value: false },
};

interface Derived {
  result: SideBySideResult | null;
  stops: readonly LayerStop[] | null;
  snapped: SnappedStop[];
  snappedById: Map<string, SnappedStop>;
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

/** Reads a picking result from this layer (null for anything not selectable). */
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

const rounded = (list: PathMarker[]): PathMarker[] => list.filter((m) => m.rounded);
const square = (list: PathMarker[]): PathMarker[] => list.filter((m) => !m.rounded);

export class PosterBraidLayer extends BraidLayer {
  static override layerName = 'PosterBraidLayer';
  static override defaultProps = { ...BraidLayer.defaultProps, ...defaultProps };

  declare props: BraidLayer['props'] & Required<PosterBraidOwnProps>;

  // Only widens the accepted props type to include this layer's own props.
  // oxlint-disable-next-line eslint/no-useless-constructor -- see above
  constructor(...props: Partial<PosterBraidLayerProps>[]) {
    super(...props);
  }

  /** Snapping is redone only for a new braid result or new stops (not on pan or zoom). */
  private derived: Derived = { result: null, stops: null, snapped: [], snappedById: new Map() };
  /** renderLayers runs on every pan frame: these keep the sublayers' data the same objects. */
  private markersMemo = new Memo<Markers>();
  private labelsMemo = new Memo<{
    placed: PlacedLabel[];
    leaders: { stopId: string; path: LonLat[] }[];
    hidden: number;
  }>();
  private reportedHidden = -1;
  private reportedPlaced: readonly PlacedLabel[] | null = null;
  private dotsMemo = new Memo<Map<string, ResolvedDot | null>>();
  /** The braid call a failure was reported for (so isLoaded does not wait forever). */
  private failedAsk = -1;
  private reportedResult: SideBySideResult | null = null;

  /** True once braid has answered for the current input and zoom (or failed for it). */
  override get isLoaded(): boolean {
    const s = this.state;
    if (!super.isLoaded || !s) return false;
    if (s.busy || s.timer !== null) return false;
    return s.result !== null || this.failedAsk === s.asked;
  }

  override raiseError(error: Error, message: string): void {
    this.failedAsk = this.state?.asked ?? -1;
    super.raiseError(error, message);
  }

  private snapped(result: SideBySideResult): Derived {
    const { stops, lineWidth, spacing } = this.props;
    if (this.derived.result === result && this.derived.stops === stops) return this.derived;
    const viewport = this.context.viewport;
    const zoom = viewport.zoom;
    const lat = 'latitude' in viewport ? Number(viewport.latitude) : 0;
    // Lanes may sit several line pitches away from a stop at low zoom: allow up to 8 pitches.
    const maxDistance = 80 + (lineWidth + spacing) * 8 * metersPerPixel(lat, zoom);
    const lines = result.lines.features.map((f) => ({
      id: f.id,
      coordinates: f.geometry.coordinates,
    }));
    const snapped = snapStops(lines, stops, maxDistance);
    this.derived = {
      result,
      stops,
      snapped,
      snappedById: new Map(snapped.map((s) => [s.stopId, s])),
    };
    return this.derived;
  }

  override renderLayers(): Layer[] {
    const base = super.renderLayers();
    const result = this.state.result;
    if (!result) return [];
    if (this.reportedResult !== result) {
      this.reportedResult = result;
      this.props.onBraidResult?.({ lines: result.lines.features.length, dropped: result.dropped });
    }
    const viewport = this.context.viewport;
    const zoom = viewport.zoom;
    const bearing = 'bearing' in viewport ? Number(viewport.bearing) : 0;
    const { stops, labelStyle, casing, lineWidth, pxPerUnit, selectedStopId } = this.props;
    const lines = base.filter((layer) => !layer.id.endsWith('-stations'));
    const { snapped, snappedById } = this.snapped(result);

    const dots = this.dotsMemo.get([stops], () => new Map(stops.map((s) => [s.id, s.dot])));
    const { spacing } = this.props;
    const markers = this.markersMemo.get([snapped, dots, zoom, lineWidth, spacing], () =>
      buildMarkers(snapped, (id) => dots.get(id) ?? null, zoom, lineWidth, spacing),
    );
    const layers: Layer[] = [];

    if (casing) {
      layers.push(
        new PathLayer(this.getSubLayerProps({ id: SUBLAYER.casing, pickable: false }), {
          data: result.lines.features,
          getPath: (f: (typeof result.lines.features)[number]) =>
            f.geometry.coordinates.map((p) => [p[0] ?? 0, p[1] ?? 0] as [number, number]),
          getColor: casing.color,
          getWidth: lineWidth + 2 * casing.width,
          widthUnits: 'pixels',
          capRounded: true,
          jointRounded: true,
        }),
      );
    }
    layers.push(...lines);
    layers.push(...this.markerLayers(markers));
    if (selectedStopId) {
      const stop = snappedById.get(selectedStopId);
      const dot = dots.get(selectedStopId);
      if (stop) {
        layers.push(
          new ScatterplotLayer(this.getSubLayerProps({ id: SUBLAYER.selection, pickable: false }), {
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
    if (labelStyle && labelStyle.size >= this.props.minLabelPx) {
      layers.push(
        ...this.labelLayers(
          stops,
          snappedById,
          labelStyle,
          pxPerUnit,
          zoom,
          bearing,
          selectedStopId,
        ),
      );
    } else if (this.reportedHidden !== 0) {
      this.reportedHidden = 0;
      this.props.onLabelsHidden?.(0);
    }
    return layers;
  }

  private markerLayers(markers: Markers): Layer[] {
    const path = (id: string, data: PathMarker[]): Layer =>
      new PathLayer(this.getSubLayerProps({ id }), {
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
      new ScatterplotLayer(this.getSubLayerProps({ id: SUBLAYER.circles }), {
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
        antialiasing: !this.props.sharpEdges,
      }),
    ];
  }

  /**
   * Device pixels per CSS pixel this layer draws at: the Deck's `useDevicePixels` (a number for
   * the export's offscreen Deck), else the screen's. Read from the props rather than the canvas,
   * which may not be sized yet on the first frames (the labels would keep blurry settings).
   */
  private pixelRatio(): number {
    const setting: unknown = this.context.deck?.props.useDevicePixels;
    if (typeof setting === 'number' && Number.isFinite(setting) && setting > 0) return setting;
    if (setting === false) return 1;
    const screen = globalThis.devicePixelRatio;
    return typeof screen === 'number' && Number.isFinite(screen) && screen > 0 ? screen : 1;
  }

  private labelLayers(
    stops: readonly LayerStop[],
    snappedById: ReadonlyMap<string, SnappedStop>,
    style: LabelStyle,
    pxPerUnit: number,
    zoom: number,
    bearing: number,
    selectedStopId: string | null,
  ): Layer[] {
    const frame = this.props.labelFrame;
    const result = this.state.result;
    const { placed, leaders, hidden } = this.labelsMemo.get(
      [
        stops,
        snappedById,
        style,
        pxPerUnit,
        frame ?? zoom,
        frame ? 0 : bearing,
        selectedStopId,
        result,
      ],
      () => {
        // Place in the document's frame (or, without one, the current viewport).
        const reference = frame ? new WebMercatorViewport(frame) : this.context.viewport;
        const placeZoom = frame ? frame.zoom : zoom;
        const placeBearing = frame ? frame.bearing : bearing;
        const project = (p: readonly number[]): [number, number] => {
          const [x = 0, y = 0] = reference.project([p[0] ?? 0, p[1] ?? 0]);
          return [x, y];
        };
        const dotSize = new Map(
          stops.map((s) => [s.id, s.dot && s.dot.shape !== 'none' ? s.dot.size : 0]),
        );
        const layout = placeLabels(stops, snappedById, {
          pxPerUnit,
          labelSize: style.size,
          bearing: placeBearing,
          dotSize: (id: string) => dotSize.get(id) ?? 0,
          metersPerPixel: (lat: number) => metersPerPixel(lat, placeZoom),
          project,
          measure: style.measure,
          forcedStopId: selectedStopId,
          lines: result?.lines.features.map((f) => f.geometry.coordinates.map(project)),
          bounds: { width: reference.width, height: reference.height },
        });
        const lines: { stopId: string; path: LonLat[] }[] = [];
        for (const l of layout.labels) {
          if (!l.leader) continue;
          lines.push({
            stopId: l.stopId,
            path: [
              screenOffsetToLonLat(l.position, l.leader.from, bearing, zoom),
              screenOffsetToLonLat(l.position, l.leader.to, bearing, zoom),
            ],
          });
        }
        return { placed: layout.labels, leaders: lines, hidden: layout.hidden };
      },
    );
    if (hidden !== this.reportedHidden) {
      this.reportedHidden = hidden;
      this.props.onLabelsHidden?.(hidden);
    }
    if (placed !== this.reportedPlaced) {
      this.reportedPlaced = placed;
      this.props.onLabelsPlaced?.(placed);
    }
    const color: Color = style.color;
    return [
      new PathLayer(this.getSubLayerProps({ id: SUBLAYER.leaders, pickable: false }), {
        data: leaders,
        getPath: (l: { path: LonLat[] }) => l.path,
        getColor: style.leader,
        getWidth: Math.max(0.75, style.size * 0.08),
        widthUnits: 'pixels',
        capRounded: true,
      }),
      new TextLayer(this.getSubLayerProps({ id: SUBLAYER.labels }), {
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
        ...sdfTextSettings(style.size, this.pixelRatio()),
        outlineColor: style.halo,
      }),
    ];
  }
}
