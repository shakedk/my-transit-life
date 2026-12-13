// Renders the poster's map one tile at a time, offscreen: a deck.gl Deck with the very layers the
// screen draws (src/map/layers.ts createPosterLayers: BraidLayer routes, snapped stops, labels),
// over an optional street map (basemap.ts), both in a hidden box one tile in size.
//
// Every tile uses the same zoom (the poster's, at the export's CSS width) and only moves the
// center, so transit-braid computes the lanes once, for the whole map, and every tile agrees
// (braid report §7). When the editor hands over the lanes its map drew (ExportOptions.lanes,
// src/map/lanes.ts), the export draws those as they are instead, so the print has the screen's
// lanes. Labels are placed in the whole map's frame (labelFrame), not per tile.
// A tile is copied only when braid has answered, every layer reports isLoaded, deck has no
// pending layer update, and the street map is idle.

import { Deck, MapView, WebMercatorViewport, type Layer } from '@deck.gl/core';
import type { LineCollection, RoutesInput } from 'transit-braid';
import { zoomAtWidth } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import { braidProblem, braidRoutesFor } from '@/map/braid-input';
import {
  casingFor,
  createPosterLayers,
  labelStyleFor,
  layerStops,
  pixelStyle,
  isBraidError,
  routeColorLookup,
} from '@/map/layers';
import type { LabelObstacle } from '@/map/labels';
import { lanesFor, type LaneSnapshot } from '@/map/lanes';
import type { DeckViewState } from '@/map/view';
import { nextFrame, throwIfAborted } from './abort';
import { createExportBasemap, type ExportBasemap } from './basemap';
import type { ExportPlan, ExportTile } from './plan';

/** Longest wait for deck.gl and braid on one tile. */
const DECK_TIMEOUT_MS = 90_000;
/** Frames in a row that must look finished before a tile is read. */
const STABLE_FRAMES = 2;

/** Deck with a peek at its layer manager (protected in deck.gl's types). */
class ExportDeck extends Deck<MapView> {
  /** Why layers still need an update, or false when none is pending. */
  pendingUpdate(): string | false {
    return this.layerManager ? this.layerManager.needsUpdate() : 'starting';
  }
}

export interface MapRendererInput {
  poster: Poster;
  plan: ExportPlan;
  /** The color behind the routes (basemaps.ts basemapBackground). */
  mapBackground: string;
  mapboxToken: string | null;
  /** labelObstacles() of the poster's frame at the export's CSS width (as the screen passes). */
  labelObstacles?: readonly LabelObstacle[] | undefined;
  /** The lanes the screen drew (ExportOptions.lanes): drawn as they are when they fit. */
  lanes?: LaneSnapshot | null | undefined;
  signal: AbortSignal;
  /** Something did not draw as it should (the export carries on). */
  onWarning?: ((message: string) => void) | undefined;
}

export class MapRenderer {
  private readonly host: HTMLDivElement;
  private readonly deck: ExportDeck;
  private basemap: ExportBasemap | null = null;
  private layers: Layer[];
  private readonly routes: RoutesInput;
  private braidAnswered = false;
  private braidFailed: string | null = null;
  /** The screen's lanes, when they fit this export (lanes.ts); null: braid is asked anew. */
  private readonly fixedLanes: LineCollection | null;
  private readonly mapViewport: WebMercatorViewport;
  private readonly zoom: number;
  private readonly bearing: number;
  private readonly plan: ExportPlan;
  private readonly input: MapRendererInput;
  private destroyed = false;

  private constructor(input: MapRendererInput) {
    this.input = input;
    const { poster, plan } = input;
    this.plan = plan;
    const css = plan.tile.cssSize;
    this.zoom = zoomAtWidth(poster.view.zoom, plan.cssWidth);
    this.bearing = poster.view.bearing;
    this.mapViewport = new WebMercatorViewport({
      width: plan.mapCss.width,
      height: plan.mapCss.height,
      longitude: poster.view.center[0],
      latitude: poster.view.center[1],
      zoom: this.zoom,
      bearing: this.bearing,
      pitch: 0,
    });

    // A box the size of one tile, out of sight but laid out (display: none would give WebGL no
    // size). The street map and deck.gl's canvas are stacked inside it.
    const host = document.createElement('div');
    host.setAttribute('aria-hidden', 'true');
    host.dataset['exportRenderer'] = 'true';
    Object.assign(host.style, {
      position: 'fixed',
      left: '-100000px',
      top: '0',
      width: `${css}px`,
      height: `${css}px`,
      overflow: 'hidden',
      pointerEvents: 'none',
      contain: 'strict',
    });
    document.body.append(host);
    this.host = host;
    const deckBox = document.createElement('div');
    Object.assign(deckBox.style, { position: 'absolute', inset: '0' });
    host.append(deckBox);

    this.routes = braidRoutesFor(poster.routes);
    // The screen's lanes, as they are: braid's session there may order them differently from a
    // fresh call after routes were added and removed (lanes.ts).
    const px = pixelStyle(poster.style, plan.cssWidth / 1000);
    this.fixedLanes = lanesFor(input.lanes, this.routes, this.zoom, px.lineWidth, px.spacing);
    if (input.lanes && !this.fixedLanes && this.routes.features.length > 0) {
      input.onWarning?.(
        'The lines were laid out again for the print, so routes that share a street may sit in another order than on screen.',
      );
    }
    this.layers = this.buildLayers(braidProblem(this.routes));
    this.deck = new ExportDeck({
      parent: deckBox,
      width: css,
      height: css,
      views: new MapView({ id: 'map', repeat: false }),
      viewState: this.viewStateFor([0, 0]),
      controller: false,
      layers: this.layers,
      useDevicePixels: plan.ratio,
      deviceProps: { webgl: { preserveDrawingBuffer: true } },
      style: { position: 'absolute', left: '0', top: '0' },
      onError: (error, layer) => {
        // Braid refused or failed: draw plain lines instead, like the screen does.
        if (isBraidError(layer) && !this.braidFailed) {
          this.braidFailed = error.message;
          this.input.onWarning?.(`Routes drawn without side-by-side lanes: ${error.message}`);
          this.layers = this.buildLayers(error.message);
          this.deck.setProps({ layers: this.layers });
        }
      },
    });
  }

  /** Creates the renderer and its street map (if the poster has one). */
  static async create(input: MapRendererInput): Promise<MapRenderer> {
    const renderer = new MapRenderer(input);
    try {
      await renderer.startBasemap();
    } catch (error) {
      renderer.destroy();
      throw error;
    }
    return renderer;
  }

  private async startBasemap(): Promise<void> {
    const { poster, plan, mapboxToken, signal } = this.input;
    const basemap = poster.basemap;
    if (basemap.kind === 'plain') return;
    const box = document.createElement('div');
    Object.assign(box.style, { position: 'absolute', inset: '0' });
    this.host.prepend(box);
    this.basemap = await createExportBasemap(box, basemap, {
      token: mapboxToken,
      paper: poster.palette.paper,
      pixelRatio: plan.ratio,
      cssSize: plan.tile.cssSize,
      view: this.viewStateFor([0, 0]),
      signal,
    });
    if (!this.basemap && basemap.kind === 'mapbox') {
      this.input.onWarning?.('No Mapbox token: the map shows its background color only.');
    }
  }

  private buildLayers(problem: string | null): Layer[] {
    const { poster, plan, mapBackground } = this.input;
    const pxPerUnit = plan.cssWidth / 1000;
    const px = pixelStyle(poster.style, pxPerUnit);
    return createPosterLayers({
      routes: this.routes,
      colorOf: routeColorLookup(poster.routes),
      stops: layerStops(poster.stops, poster.style, poster.palette, pxPerUnit),
      px,
      pxPerUnit,
      labelStyle: labelStyleFor(poster.fonts, poster.palette, mapBackground, px.labelSize),
      // The whole map's frame at the export's size: placement matches the screen in every tile.
      labelFrame: {
        longitude: poster.view.center[0],
        latitude: poster.view.center[1],
        zoom: this.zoom,
        bearing: this.bearing,
        width: plan.mapCss.width,
        height: plan.mapCss.height,
      },
      labelObstacles: this.input.labelObstacles,
      casing: casingFor(poster.basemap.kind, mapBackground, px),
      braidProblem: problem,
      lanes: this.fixedLanes,
      selectedStopId: null,
      interactive: false,
      onBraidResult: () => {
        this.braidAnswered = true;
      },
      onLabelsHidden: null,
      // Labels are sized for print; the screen's thumbnail cut-off does not apply.
      minLabelPx: 0,
      // deck.gl blurs circle edges over 1 CSS px: at 3+ device px per CSS px, draw them hard.
      sharpEdges: plan.ratio >= 3,
    });
  }

  /** The view for a tile centered `offset` CSS px from the map's center. */
  private viewStateFor(offset: readonly [number, number]): DeckViewState {
    const { width, height } = this.plan.mapCss;
    const [longitude = 0, latitude = 0] = this.mapViewport.unproject([
      width / 2 + offset[0],
      height / 2 + offset[1],
    ]);
    return { longitude, latitude, zoom: this.zoom, bearing: this.bearing, pitch: 0 };
  }

  /** True when the export draws the screen's lanes (not a braid call of its own). */
  usesScreenLanes(): boolean {
    return this.fixedLanes !== null && !braidProblem(this.routes);
  }

  private routesReady(): boolean {
    if (this.routes.features.length === 0) return true;
    if (this.usesScreenLanes()) return true;
    if (this.braidFailed || braidProblem(this.routes)) return true;
    return this.braidAnswered;
  }

  /** Waits until deck.gl has drawn everything for the current view (see the top). */
  private async settle(signal: AbortSignal): Promise<void> {
    const css = this.plan.tile.cssSize;
    const started = performance.now();
    let stable = 0;
    while (stable < STABLE_FRAMES) {
      // oxlint-disable-next-line no-await-in-loop -- polls one frame at a time, on purpose
      await nextFrame(signal);
      const ready =
        this.deck.isInitialized &&
        this.deck.width === css &&
        this.deck.height === css &&
        this.deck.pendingUpdate() === false &&
        this.routesReady() &&
        this.layers.every((layer) => layer.isLoaded);
      stable = ready ? stable + 1 : 0;
      if (performance.now() - started > DECK_TIMEOUT_MS) {
        throw new Error('The map took too long to draw');
      }
    }
  }

  /**
   * Draws one tile into `target` (a band canvas whose first row is output row `bandY`): the
   * street map, then the routes, stops and labels, clipped to the tile's copy rect.
   */
  async renderTile(
    tile: ExportTile,
    target: CanvasRenderingContext2D,
    bandY: number,
  ): Promise<void> {
    const { signal } = this.input;
    throwIfAborted(signal);
    const view = this.viewStateFor(tile.offsetCss);
    if (this.basemap) await this.basemap.show(view, signal);
    this.deck.setProps({ viewState: view });
    await this.settle(signal);
    // Draw now and copy in the same task, so the drawing buffer is the frame just drawn.
    this.deck.redraw('export tile');
    const deckCanvas = this.deck.getCanvas();
    const size = this.plan.tile.size;
    if (!deckCanvas || deckCanvas.width !== size || deckCanvas.height !== size) {
      throw new Error(
        `The map canvas is ${deckCanvas?.width ?? 0} × ${deckCanvas?.height ?? 0} px, expected ${size}`,
      );
    }
    const { copy, render } = tile;
    const sx = copy.x - render.x;
    const sy = copy.y - render.y;
    target.save();
    target.imageSmoothingEnabled = false;
    if (this.basemap) {
      const canvas = this.basemap.canvas();
      if (canvas.width === size && canvas.height === size) {
        target.drawImage(
          canvas,
          sx,
          sy,
          copy.width,
          copy.height,
          copy.x,
          copy.y - bandY,
          copy.width,
          copy.height,
        );
      } else {
        this.input.onWarning?.(
          `The street map drew at ${canvas.width} × ${canvas.height} px instead of ${size}: left out`,
        );
      }
    }
    target.drawImage(
      deckCanvas,
      sx,
      sy,
      copy.width,
      copy.height,
      copy.x,
      copy.y - bandY,
      copy.width,
      copy.height,
    );
    target.restore();
  }

  /** The Mapbox wordmark, when the map is Mapbox. */
  logo(): HTMLImageElement | null {
    return this.basemap?.logo() ?? null;
  }

  /** The street map's last error, if any. */
  basemapError(): string | null {
    return this.basemap?.error() ?? null;
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    try {
      this.deck.finalize();
    } finally {
      this.basemap?.remove();
      this.basemap = null;
      this.host.remove();
    }
  }
}
