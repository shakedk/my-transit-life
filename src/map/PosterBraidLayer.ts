// BraidLayer, extended for posters (braid report §4). transit-braid-deck's BraidLayer draws the
// routes side by side and a fixed dark bar per station; it has no result callback. This subclass
// reads `state.result` (the shifted lines) and draws on them what must sit on the lanes
// (stop-layers.ts): a casing for street maps, stop markers snapped to the lanes (replacing
// braid's station bars), and labels with leader lines in the poster's body font.
// It also makes `isLoaded` wait for braid's answer, so an export can wait for finished lines.
// Pin transit-braid-deck exactly: `state.result`, `busy` and `timer` are public in its types but
// not documented as stable (0.x).

import type { DefaultProps, Layer } from '@deck.gl/core';
import type { SideBySideResult } from 'transit-braid';
import { BraidLayer, type BraidLayerProps } from 'transit-braid-deck';
import type { LaneSnapshot } from './lanes';
import {
  deckPixelRatio,
  StopLayers,
  stopLayersDefaultProps,
  type StopLayersHost,
  type StopLayersProps,
} from './stop-layers';

export {
  MIN_EDITOR_LABEL_PX,
  MIN_LABEL_PX,
  pickedKind,
  placedLabelOf,
  SUBLAYER,
  type LabelFrame,
  type LabelStyle,
  type LayerStop,
  type PickedKind,
} from './stop-layers';

/** What the layer reports after each braid answer (for tests, status and export). */
export interface BraidStatus {
  lines: number;
  dropped: readonly (string | number)[];
  /**
   * The lines drawn and what braid made them for, so the export can draw the same lanes
   * (lanes.ts). Null while a newer call is already under way (its answer reports them).
   */
  lanes: LaneSnapshot | null;
}

export interface PosterBraidOwnProps extends StopLayersProps {
  /** Called after each new braid result is drawn. */
  onBraidResult: ((status: BraidStatus) => void) | null;
}

export type PosterBraidLayerProps = BraidLayerProps & Partial<PosterBraidOwnProps>;

const defaultProps: DefaultProps<PosterBraidOwnProps> = {
  ...stopLayersDefaultProps,
  onBraidResult: { type: 'function', value: null, optional: true },
};

export class PosterBraidLayer extends BraidLayer {
  static override layerName = 'PosterBraidLayer';
  static override defaultProps = { ...BraidLayer.defaultProps, ...defaultProps };

  declare props: BraidLayer['props'] & Required<PosterBraidOwnProps>;

  // Only widens the accepted props type to include this layer's own props.
  // oxlint-disable-next-line eslint/no-useless-constructor -- see above
  constructor(...props: Partial<PosterBraidLayerProps>[]) {
    super(...props);
  }

  private readonly stopLayers = new StopLayers();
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

  override renderLayers(): Layer[] {
    const base = super.renderLayers();
    const result = this.state.result;
    if (!result) return [];
    if (this.reportedResult !== result) {
      this.reportedResult = result;
      // With no call under way, the result is for the current data, widths and state.zoom.
      const s = this.state;
      const lanes: LaneSnapshot | null =
        s.busy || s.zoom === null
          ? null
          : {
              routes: this.props.data,
              lines: result.lines,
              zoom: s.zoom,
              lineWidth: this.props.lineWidth,
              spacing: this.props.spacing,
            };
      this.props.onBraidResult?.({
        lines: result.lines.features.length,
        dropped: result.dropped,
        lanes,
      });
    }
    const host: StopLayersHost = {
      viewport: this.context.viewport,
      pixelRatio: deckPixelRatio(this.context.deck?.props.useDevicePixels),
      sub: (id, pickable) =>
        this.getSubLayerProps(pickable === undefined ? { id } : { id, pickable }),
      props: this.props,
      lineWidth: this.props.lineWidth,
      spacing: this.props.spacing,
    };
    // Braid's own station bars are replaced by our markers.
    const lines = base.filter((layer) => !layer.id.endsWith('-stations'));
    return this.stopLayers.render(host, result.lines.features, lines);
  }
}
