// The routes as plain lines, for when transit-braid cannot draw them (too many or too long
// routes, the antimeridian, a braid error): each route's line as it is, not side by side, with
// the same stops, labels, picking and drags as the braided map (stop-layers.ts). The export also
// draws the screen's braid lanes with it, as they are (lanes.ts), with their `spacing`. Near the
// antimeridian, every coordinate is moved by whole turns to the view's side of the globe, so a
// route from 179.5° to -179.4° draws as one short line.

import {
  CompositeLayer,
  type Color,
  type DefaultProps,
  type Layer,
  type UpdateParameters,
} from '@deck.gl/core';
import { PathLayer } from '@deck.gl/layers';
import type { RoutesInput } from 'transit-braid';
import type { BraidRoute } from 'transit-braid-deck';
import {
  deckPixelRatio,
  StopLayers,
  stopLayersDefaultProps,
  SUBLAYER,
  type DrawnLine,
  type LayerStop,
  type StopLayersProps,
} from './stop-layers';

export interface PosterLinesOwnProps extends StopLayersProps {
  data: RoutesInput;
  getColor: (route: BraidRoute) => Color;
  /** Line width in pixels. */
  lineWidth: number;
  /**
   * The gap between lanes in pixels, when `data` already holds lanes side by side (the screen's
   * braid lines, which the export draws as they are); 0 for plain, unbundled lines.
   */
  spacing: number;
}

const defaultProps: DefaultProps<PosterLinesOwnProps> = {
  ...stopLayersDefaultProps,
  data: { type: 'object', value: { type: 'FeatureCollection', features: [] } },
  getColor: { type: 'function', value: () => [128, 128, 128, 255] },
  lineWidth: { type: 'number', value: 4 },
  spacing: { type: 'number', value: 0 },
};

/** `lon` moved by whole turns to within half a turn of `center`. */
function near(lon: number, center: number): number {
  let l = lon;
  while (l - center > 180) l -= 360;
  while (center - l > 180) l += 360;
  return l;
}

/** A route's line as drawn, with the route it came from (for its color). */
interface PlainLine extends DrawnLine {
  route: BraidRoute;
}

interface LinesState {
  lines: PlainLine[];
  stops: readonly LayerStop[];
  center: number;
  [key: string]: unknown;
}

export class PosterLinesLayer extends CompositeLayer<PosterLinesOwnProps> {
  static override layerName = 'PosterLinesLayer';
  static override defaultProps = defaultProps;

  declare state: LinesState;
  private readonly stopLayers = new StopLayers();

  /** The side of the globe the map shows: the label frame's (stable while panning). */
  private center(): number {
    const viewport = this.context.viewport;
    const longitude = 'longitude' in viewport ? Number(viewport.longitude) : 0;
    return Math.round(this.props.labelFrame?.longitude ?? longitude);
  }

  override updateState({ props, oldProps }: UpdateParameters<this>): void {
    const center = this.center();
    if (
      !this.state.lines ||
      props.data !== oldProps.data ||
      props.stops !== oldProps.stops ||
      center !== this.state.center
    ) {
      const wraps = props.data.features.some((f) =>
        f.geometry.coordinates.some((p) => Math.abs((p[0] ?? 0) - center) > 180),
      );
      const lines: PlainLine[] = props.data.features.map((f) => ({
        route: f,
        id: f.id ?? '',
        geometry: {
          coordinates: wraps
            ? f.geometry.coordinates.map((p) => [near(p[0] ?? 0, center), p[1] ?? 0])
            : f.geometry.coordinates,
        },
      }));
      const stops = wraps
        ? props.stops.map((s) => ({
            ...s,
            position: [near(s.position[0], center), s.position[1]] as [number, number],
          }))
        : props.stops;
      this.setState({ lines, stops, center });
    }
  }

  override renderLayers(): Layer[] {
    const { lines, stops } = this.state;
    const colorOf = this.props.getColor;
    const line = new PathLayer({
      ...this.getSubLayerProps({ id: SUBLAYER.lines }),
      data: lines,
      getPath: (f: PlainLine) =>
        f.geometry.coordinates.map((p): [number, number] => [p[0] ?? 0, p[1] ?? 0]),
      getColor: (f: PlainLine) => colorOf(f.route),
      getWidth: this.props.lineWidth,
      widthUnits: 'pixels',
      capRounded: true,
      jointRounded: true,
    });
    return this.stopLayers.render(
      {
        viewport: this.context.viewport,
        pixelRatio: deckPixelRatio(this.context.deck?.props.useDevicePixels),
        sub: (id, pickable) =>
          this.getSubLayerProps(pickable === undefined ? { id } : { id, pickable }),
        props: { ...this.props, stops },
        lineWidth: this.props.lineWidth,
        spacing: this.props.spacing,
      },
      lines,
      [line],
    );
  }
}
