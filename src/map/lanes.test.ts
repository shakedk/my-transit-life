// Lane parity (owner's answer 15): the export draws the lanes the editor's map drew. A real
// transit-braid session (its Node entry, on this thread) goes through the edits an editor makes;
// the export, at another size, must then draw exactly those lines, in the same lane order.
import { createSession } from 'transit-braid';
import type { LineCollection } from 'transit-braid';
import { describe, expect, it } from 'vitest';
import { zoomAtWidth } from '@/domain/paper';
import type { PosterRoute } from '@/domain/poster';
import { toBraidRoutes } from './braid-input';
import { createPosterLayers, FIXED_LANES_LAYER_ID, pixelStyle, ROUTES_LAYER_ID } from './layers';
import { lanesFor, sameRoutes, type LaneSnapshot } from './lanes';

const route = (id: string, line: [number, number][]): PosterRoute => ({
  id,
  networkId: 'o-u33d-test',
  onestopId: null,
  shortName: id,
  name: '',
  mode: 'tram',
  color: '#336699',
  geometry: { type: 'MultiLineString', coordinates: [line] },
});

// Four routes share one street (latitude 52.50, 13.40° to 13.44° E), then fan out.
const A = route('A', [
  [13.38, 52.52],
  [13.4, 52.5],
  [13.44, 52.5],
  [13.46, 52.48],
]);
const B = route('B', [
  [13.38, 52.48],
  [13.4, 52.5],
  [13.44, 52.5],
  [13.46, 52.52],
]);
const C = route('C', [
  [13.39, 52.5],
  [13.4, 52.5],
  [13.44, 52.5],
  [13.45, 52.5],
]);
const D = route('D', [
  [13.4, 52.53],
  [13.41, 52.5],
  [13.43, 52.5],
  [13.44, 52.47],
]);

/** The routes across the shared street, north to south (where each lane crosses 13.42° E). */
function laneOrder(lines: LineCollection): string[] {
  const at = lines.features.map((f) => {
    let best = f.geometry.coordinates[0] ?? [0, 0];
    for (const p of f.geometry.coordinates) {
      if (Math.abs((p[0] ?? 0) - 13.42) < Math.abs((best[0] ?? 0) - 13.42)) best = p;
    }
    return { id: String(f.id), lat: best[1] ?? 0 };
  });
  return at.toSorted((a, b) => b.lat - a.lat).map((x) => x.id);
}

const STYLE = { lineWidth: 8, lineGap: 2 } as const;
const VIEW_ZOOM = 13.5;

/** What a map `width` CSS px wide calls braid with (the screen's PosterMap, the export's tiles). */
function scaleAt(width: number) {
  const px = pixelStyle(
    { ...STYLE, dot: { shape: 'circle', size: 10, fill: null, stroke: null }, labelSize: 18 },
    width / 1000,
  );
  return { zoom: zoomAtWidth(VIEW_ZOOM, width), lineWidth: px.lineWidth, spacing: px.spacing };
}

describe('lane parity between the editor and the export', () => {
  it('draws the editor’s lanes, in their order, after routes were added and removed', async () => {
    // The editor's map, 620 CSS px wide: one session through a series of edits.
    const screen = scaleAt(620);
    const session = createSession();
    const edits = [[A], [A, B], [A, B, C, D], [B, C, D], [B, C, D, A]];
    let snapshot: LaneSnapshot | null = null;
    try {
      for (const routes of edits) {
        const input = toBraidRoutes(routes);
        // oxlint-disable-next-line no-await-in-loop -- edits happen one after another
        const result = await session.sideBySide(input, screen);
        // What PosterBraidLayer reports with each answer.
        snapshot = { routes: input, lines: result.lines, ...screen };
      }
    } finally {
      session.close();
    }
    if (!snapshot) throw new Error('no result');
    const editorOrder = laneOrder(snapshot.lines);
    expect(editorOrder).toHaveLength(4);

    // The export, 992 CSS px wide, from the same poster read again (new but equal objects).
    const print = scaleAt(992);
    const routes = toBraidRoutes([B, C, D, A]);
    expect(routes).not.toBe(snapshot.routes);
    const lanes = lanesFor(snapshot, routes, print.zoom, print.lineWidth, print.spacing);
    expect(lanes).toBe(snapshot.lines);

    // The export's layers draw exactly those lines.
    const px = { lineWidth: print.lineWidth, spacing: print.spacing, labelSize: 18 };
    const [layer] = createPosterLayers({
      routes,
      colorOf: () => [0, 0, 0, 255],
      stops: [],
      px,
      pxPerUnit: 0.992,
      labelStyle: null,
      labelFrame: null,
      casing: null,
      braidProblem: null,
      lanes,
      selectedStopId: null,
      interactive: false,
      onBraidResult: null,
      onLabelsHidden: null,
    });
    expect(layer?.id).toBe(FIXED_LANES_LAYER_ID);
    const drawn: unknown = layer?.props.data;
    expect(drawn).toBe(snapshot.lines);
    expect(laneOrder(snapshot.lines)).toEqual(editorOrder);
  });
});

describe('lanesFor', () => {
  const input = toBraidRoutes([A, B]);
  const lines: LineCollection = {
    type: 'FeatureCollection',
    features: input.features.map((f) => ({
      type: 'Feature',
      id: f.id ?? '',
      properties: null,
      geometry: { type: 'LineString', coordinates: f.geometry.coordinates.map((p) => [...p]) },
    })),
  };
  const screen = scaleAt(600);
  const snapshot: LaneSnapshot = { routes: input, lines, ...screen };

  it('takes the snapshot at any size of the same scale, and nothing without one', () => {
    for (const width of [300, 600, 1000, 2400]) {
      const at = scaleAt(width);
      expect(lanesFor(snapshot, input, at.zoom, at.lineWidth, at.spacing)).toBe(lines);
    }
    expect(lanesFor(null, input, screen.zoom, screen.lineWidth, screen.spacing)).toBeNull();
  });

  it('refuses lanes made at another scale (mid-zoom, other widths)', () => {
    const { zoom, lineWidth, spacing } = screen;
    expect(lanesFor(snapshot, input, zoom + 0.5, lineWidth, spacing)).toBeNull();
    expect(lanesFor(snapshot, input, zoom, lineWidth * 1.5, spacing)).toBeNull();
    expect(lanesFor(snapshot, input, zoom, lineWidth, spacing + 1)).toBeNull();
  });

  it('refuses lanes made for other routes: one more or less, another order, a moved point', () => {
    const { zoom, lineWidth, spacing } = screen;
    const check = (routes: PosterRoute[]) =>
      lanesFor(snapshot, toBraidRoutes(routes), zoom, lineWidth, spacing);
    expect(check([A, B])).toBe(lines);
    expect(check([A])).toBeNull();
    expect(check([A, B, C])).toBeNull();
    expect(check([B, A])).toBeNull();
    const moved = route('B', [
      [13.38, 52.48],
      [13.4, 52.5],
      [13.44, 52.5001],
      [13.46, 52.52],
    ]);
    expect(check([A, moved])).toBeNull();
  });

  it('refuses a snapshot whose lines do not match its routes', () => {
    const { zoom, lineWidth, spacing } = screen;
    const short = { ...snapshot, lines: { ...lines, features: lines.features.slice(0, 1) } };
    expect(lanesFor(short, input, zoom, lineWidth, spacing)).toBeNull();
    const swapped = { ...snapshot, lines: { ...lines, features: lines.features.toReversed() } };
    expect(lanesFor(swapped, input, zoom, lineWidth, spacing)).toBeNull();
  });

  it('compares routes by value', () => {
    expect(sameRoutes(input, toBraidRoutes([A, B]))).toBe(true);
    expect(sameRoutes(input, input)).toBe(true);
    expect(sameRoutes(input, toBraidRoutes([A, C]))).toBe(false);
  });

  it('draws braid itself when there is no snapshot', () => {
    const at = scaleAt(600);
    const [layer] = createPosterLayers({
      routes: input,
      colorOf: () => [0, 0, 0, 255],
      stops: [],
      px: { lineWidth: at.lineWidth, spacing: at.spacing, labelSize: 18 },
      pxPerUnit: 0.6,
      labelStyle: null,
      labelFrame: null,
      casing: null,
      braidProblem: null,
      lanes: null,
      selectedStopId: null,
      interactive: false,
      onBraidResult: null,
      onLabelsHidden: null,
    });
    expect(layer?.id).toBe(ROUTES_LAYER_ID);
  });
});
