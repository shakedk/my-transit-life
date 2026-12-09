// Runs in real Chromium (SwiftShader WebGL), plain background only: a poster with Hebrew stop
// names (testing/hebrew-poster.ts). deck.gl's TextLayer gets the labels in visual order, the DOM
// frame keeps its text in logical order (the browser lays it out), Hebrew is set in the Hebrew
// fallback font, and the print export draws the poster.
import { CompositeLayer, Deck, MapView, type Layer } from '@deck.gl/core';
import { afterEach, describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import '@/fonts/load-fonts';
import { zoomAtWidth } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import { exportPoster } from '@/export/export-poster';
import { decodePng } from '@/export/testing/decode-png';
import { braidProblem, braidRoutesFor } from '@/map/braid-input';
import type { PlacedLabel } from '@/map/labels';
import {
  createPosterLayers,
  labelStyleFor,
  layerStops,
  pixelStyle,
  routeColorLookup,
} from '@/map/layers';
import { PosterView, type MapStatus } from '@/poster/PosterView';
import { useFontsReady } from '@/poster/use-fonts';
import { toVisualOrder } from './bidi';
import { HEBREW_FONT_FAMILY } from './fonts';
import { HEBREW_STOP_NAMES, hebrewPoster } from './testing/hebrew-poster';

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** The labels sublayer of the poster's routes layer, once it has drawn. */
function labelsLayer(layers: readonly Layer[]): Layer | undefined {
  const routes = layers[0];
  if (!(routes instanceof CompositeLayer)) return undefined;
  return routes.getSubLayers().find((l) => l.id.endsWith('-labels'));
}

/** What a TextLayer draws for each of its data items: its getText accessor's answers. */
function drawnTexts(layer: Layer): string[] {
  const props: object = layer.props;
  if (!('getText' in props) || typeof props.getText !== 'function') throw new Error('no getText');
  const getText = props.getText;
  const data: unknown = layer.props.data;
  if (!Array.isArray(data)) throw new Error('labels data is not an array');
  return data.map((d: unknown, index) => String(getText(d, { index, data, target: [] })));
}

/** Draws the poster's map layers (as PosterMap and the export make them) in a small Deck. */
async function renderMapLayers(poster: Poster) {
  const width = 600;
  const height = 600;
  const host = document.createElement('div');
  Object.assign(host.style, { position: 'relative', width: `${width}px`, height: `${height}px` });
  document.body.append(host);
  const pxPerUnit = width / 1000;
  const px = pixelStyle(poster.style, pxPerUnit);
  const routes = braidRoutesFor(poster.routes);
  let placed: readonly PlacedLabel[] = [];
  const layers = createPosterLayers({
    routes,
    colorOf: routeColorLookup(poster.routes),
    stops: layerStops(poster.stops, poster.style, poster.palette, pxPerUnit),
    px,
    pxPerUnit,
    labelStyle: labelStyleFor(poster.fonts, poster.palette, '#ffffff', px.labelSize),
    labelFrame: null,
    casing: null,
    braidProblem: braidProblem(routes),
    selectedStopId: null,
    interactive: false,
    onBraidResult: null,
    onLabelsHidden: null,
    onLabelsPlaced: (labels) => {
      placed = labels;
    },
    minLabelPx: 0,
  });
  const deck = new Deck({
    parent: host,
    width,
    height,
    views: new MapView({ id: 'map', repeat: false }),
    viewState: {
      longitude: poster.view.center[0],
      latitude: poster.view.center[1],
      zoom: zoomAtWidth(poster.view.zoom, width),
      bearing: 0,
      pitch: 0,
    },
    controller: false,
    layers,
  });
  cleanups.push(() => {
    deck.finalize();
    host.remove();
  });
  await expect.poll(() => placed.length, { timeout: 30_000 }).toBe(poster.stops.length);
  await expect.poll(() => labelsLayer(layers), { timeout: 30_000 }).toBeDefined();
  const labels = labelsLayer(layers);
  if (!labels) throw new Error('no labels layer');
  return { placed, drawn: drawnTexts(labels) };
}

/** Waits for the poster fonts and the Hebrew fallback, like PosterView does. */
function FontsProbe({ onReady }: { onReady: () => void }) {
  const ready = useFontsReady(['bebas-neue', 'inter']);
  if (ready) onReady();
  return null;
}

describe('a poster with Hebrew stop names', () => {
  it('hands deck.gl its labels in visual order', async () => {
    let ready = false;
    await render(<FontsProbe onReady={() => (ready = true)} />);
    await expect.poll(() => ready, { timeout: 10_000 }).toBe(true);
    // The Hebrew fallback loaded before any label was rasterized.
    expect(document.fonts.check(`600 16px ${HEBREW_FONT_FAMILY}`, 'שלום')).toBe(true);

    const poster = hebrewPoster();
    const { placed, drawn } = await renderMapLayers(poster);
    // Placement keeps the logical text; what reaches the TextLayer is in visual order.
    const byLogical = new Map(placed.map((label, i) => [label.text, drawn[i]]));
    expect(byLogical.get(HEBREW_STOP_NAMES.shalom)).toBe('םולש');
    expect(byLogical.get(HEBREW_STOP_NAMES.start)).toBe('םי תב-10');
    expect(byLogical.get(HEBREW_STOP_NAMES.junction)).toBe('ןיגב ךרד/תויממוקה ל"קר.ת');
    expect(byLogical.get(HEBREW_STOP_NAMES.station)).toBe('(6 המוק) תיזכרמ הנחת');
    expect(byLogical.get(HEBREW_STOP_NAMES.azrieli)).toBe('Azrieli ילאירזע');
    for (const [logical, visual] of byLogical) expect(visual).toBe(toVisualOrder(logical));
  });

  it('leaves Latin labels as they are', async () => {
    const poster = hebrewPoster();
    const latin = poster.stops.map((s, i) => ({
      ...s,
      label: { ...s.label, text: ['S+U Alexanderplatz', 'Zoo (Ost)', 'U6', 'Hbf', 'X'][i] ?? 'Y' },
    }));
    const { placed, drawn } = await renderMapLayers({ ...poster, stops: latin });
    expect(drawn).toEqual(placed.map((l) => l.text));
  });

  it('keeps DOM text in logical order, in the Hebrew fallback font', async () => {
    const statuses: MapStatus[] = [];
    const screen = await render(
      <div style={{ width: '420px' }}>
        <PosterView poster={hebrewPoster()} onMapStatus={(s) => statuses.push(s)} />
      </div>,
    );
    await expect.poll(() => statuses.at(-1)?.state, { timeout: 30_000 }).toBe('ready');
    expect(statuses.at(-1)?.labelsHidden).toBe(0);
    const figure = screen.getByTestId('poster-view');
    await expect.element(figure).toHaveAttribute('data-fonts-ready', 'true');
    // The browser lays out DOM text itself: it is stored and shown in logical order.
    const title = screen.getByText('קווי דן');
    await expect.element(title).toBeVisible();
    expect(getComputedStyle(title.element()).fontFamily).toContain('Noto Sans Hebrew Variable');
  });

  it('exports a print PNG of it', async () => {
    const warnings: string[] = [];
    const blob = await exportPoster(hebrewPoster(), {
      format: 'png',
      paper: 'A4',
      dpi: 150,
      onWarning: (message) => warnings.push(message),
    });
    expect(warnings).toEqual([]);
    const png = decodePng(new Uint8Array(await blob.arrayBuffer()));
    expect([png.width, png.height]).toEqual([1240, 1754]);
  });
});
