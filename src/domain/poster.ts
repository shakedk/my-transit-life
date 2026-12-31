// The poster document: everything needed to draw one poster, as plain JSON.
//
// This is the contract between the parts of the app:
//   - the editor (src/editor) keeps one Poster in its store, saves it to IndexedDB and
//     imports/exports it as JSON;
//   - the renderer (src/map, src/poster) draws a Poster and nothing else;
//   - the data layer (src/data) supplies the routes and stops copied into it.
// Every Poster that enters the app from outside (IndexedDB, an imported file) goes through
// parsePoster() first, which checks it against the schema, caps every size and moves old
// versions forward. Units: see src/domain/paper.ts (poster units, the map zoom).
//
// Changing the schema: add a field with a default only when old files can still be read;
// anything else bumps POSTER_SCHEMA_VERSION and adds a step to migrate().

import { z } from 'zod';
import { FONT_IDS, fontIdSchema } from './fonts';
import { countPoints, hexColorSchema, lonLatSchema, multiLineStringSchema } from './geo';
import {
  localIdSchema,
  networkIdSchema,
  newLocalId,
  routeIdSchema,
  routeOnestopIdSchema,
  stopIdSchema,
} from './ids';
import { routeModeSchema, networkSourceSchema } from './network';
import { orientationSchema, paperSizeSchema } from './paper';
import {
  builtinStickerIdSchema,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_DIMENSION,
  uploadMimeTypeSchema,
} from './stickers';

/**
 * The current version. History:
 *   1: the first. A hidden stop was a `none` dot with its label off; a flipped sticker was a
 *      mirrored copy of its image.
 *   2: `stop.visible`, `stop.offLine`, `sticker.flipX`, `text.badgeText`, `fontsChosenByUser`.
 *   3: no `mapbox` basemap. Its terms forbid print, so a Mapbox map becomes an OpenFreeMap one.
 *   4: `networks` (up to 6) replaces `network`, and each route has its `networkId`. One poster
 *      can mix lines from several transit systems.
 */
export const POSTER_SCHEMA_VERSION = 4;

/** Size caps, so a hostile or broken file can't exhaust memory or hang the renderer. */
export const POSTER_LIMITS = {
  /** Routes on one poster. transit-braid draws at most 70 lines in total (src/map flattens). */
  routes: 30,
  /**
   * Networks (transit systems) on one poster. The credit names each of them, and a long credit
   * does not fit the poster's bottom strip on print.
   */
  networks: 6,
  /** Stops on one poster. */
  stops: 1000,
  /** Stickers on one poster. */
  stickers: 100,
  /** Points in all route geometries together (transit-braid's own limit is 1,000,000). */
  points: 1_000_000,
  /** Characters in a title. */
  title: 120,
  /** Characters in a subtitle. */
  subtitle: 240,
  /** Characters in a stop label, a route or stop name, or the poster's name. */
  name: 200,
  label: 120,
  /** Characters in the Swiss layout's badge text (a line name such as "U2" or "S41"). */
  badge: 8,
} as const;

// --- Pieces -----------------------------------------------------------------------------------

/**
 * A network the poster's routes come from. Its `id` is the key: sample ids end in `~sample`
 * (src/data/sample-provider.ts), so a sample and a live network never share an id, and the app
 * routes every call by the id alone.
 */
export const posterNetworkSchema = z.object({
  source: networkSourceSchema,
  id: networkIdSchema,
  name: z.string().max(POSTER_LIMITS.name),
  /** The data credit the poster must show (NetworkSummary.attribution), or null. */
  attribution: z.string().max(500).nullable(),
});
export type PosterNetwork = z.infer<typeof posterNetworkSchema>;

/** A route drawn on the poster, with its geometry copied in (the poster works offline). */
export const posterRouteSchema = z.object({
  /** The route's key (RouteSummary.id): unique, unlike the Onestop id. */
  id: routeIdSchema,
  /** The id of the network it comes from: one of the poster's `networks`. */
  networkId: networkIdSchema,
  onestopId: routeOnestopIdSchema.nullable(),
  shortName: z.string().max(POSTER_LIMITS.name),
  name: z.string().max(POSTER_LIMITS.name),
  mode: routeModeSchema,
  /** The color it is drawn in (the feed's color, or one the user picked). */
  color: hexColorSchema,
  geometry: multiLineStringSchema,
});
export type PosterRoute = z.infer<typeof posterRouteSchema>;

export const DOT_SHAPES = ['circle', 'ring', 'square', 'bar', 'none'] as const;

/** How a stop's dot looks. Sizes in poster units. Null colors mean "use the palette". */
export const dotStyleSchema = z.object({
  shape: z.enum(DOT_SHAPES),
  size: z.number().min(0).max(100),
  fill: hexColorSchema.nullable(),
  stroke: hexColorSchema.nullable(),
});
export type DotStyle = z.infer<typeof dotStyleSchema>;

export const TEXT_ANCHORS = ['start', 'middle', 'end'] as const;

/** A stop's label. The offset is from the stop's dot to the label's anchor, in poster units. */
export const stopLabelSchema = z.object({
  text: z.string().max(POSTER_LIMITS.label),
  visible: z.boolean(),
  offset: z.tuple([z.number().min(-5000).max(5000), z.number().min(-5000).max(5000)]),
  anchor: z.enum(TEXT_ANCHORS),
});
export type StopLabel = z.infer<typeof stopLabelSchema>;

/** A stop shown on the poster. `position` is where it is drawn (the user may drag it). */
export const posterStopSchema = z.object({
  id: stopIdSchema,
  name: z.string().max(POSTER_LIMITS.name),
  position: lonLatSchema,
  /** The poster's routes that serve this stop (transit-braid draws station bars across them). */
  routeIds: z.array(routeIdSchema).max(POSTER_LIMITS.routes),
  /** This stop's own dot, or null for the poster's default (PosterStyle.dot). */
  dot: dotStyleSchema.nullable(),
  label: stopLabelSchema,
  /**
   * Whether the stop is drawn (its dot and its label). Missing means true: the data layer makes
   * stops without it. A hidden stop stays on the poster, with its own dot and label as they were,
   * so it can come back; it still counts toward POSTER_LIMITS.stops. Use isStopVisible().
   */
  visible: z.boolean().optional(),
  /**
   * The stop is not on its route's drawn line (a branch: the poster draws each route's longest
   * part; the data layer's `offLineStopIds`). The editor hides such stops when it adds them and
   * offers to show them again.
   */
  offLine: z.boolean().optional(),
});
export type PosterStop = z.infer<typeof posterStopSchema>;

/** Whether a stop is drawn (`visible` missing means drawn). */
export function isStopVisible(stop: Pick<PosterStop, 'visible'>): boolean {
  return stop.visible !== false;
}

/** OpenFreeMap styles (https://tiles.openfreemap.org/styles/<name>; all answered 2026-12-08). */
export const OPENFREEMAP_STYLES = ['positron', 'liberty', 'bright', 'dark', 'fiord'] as const;

/**
 * Our own street-map styles (src/map/designed-styles.ts): built in the app on OpenFreeMap's
 * vector tiles, made for posters (no icons, flat roads). `tinted` and `water` take their colors
 * from the poster's palette; the others have fixed colors.
 */
export const DESIGNED_STYLES = ['tinted', 'water', 'ink', 'atlas', 'blueprint', 'noir'] as const;

/** Every street-map style a poster can use: OpenFreeMap's and ours. */
export const BASEMAP_STYLES = [...OPENFREEMAP_STYLES, ...DESIGNED_STYLES] as const;

/**
 * How a street map is toned for the poster (src/map/basemap-style.ts): its own colors, mostly
 * desaturated, or gray and washed toward the paper. Optional: each style has its own default.
 */
export const BASEMAP_TONES = ['natural', 'muted', 'faded'] as const;

/**
 * Which of the street map's own names show: none, a few (districts and water), or all place
 * names. Optional: missing means `minimal`, so the poster's labels stay the loudest text.
 */
export const BASEMAP_LABELS = ['none', 'minimal', 'all'] as const;
export const DEFAULT_BASEMAP_LABELS = 'minimal';

/**
 * The map's background, two kinds:
 *   - `plain`: a solid color, no tiles. Needs no key and no network: every test uses it.
 *   - `openfreemap`: street map from MapLibre GL + OpenFreeMap tiles, keyless (OSM attribution).
 *     The default for new posters. `style` is an OpenFreeMap style or one of ours.
 * The street map draws `fallbackColor` while tiles load or when it is offline.
 */
export const basemapSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('plain'), color: hexColorSchema }),
  z.object({
    kind: z.literal('openfreemap'),
    style: z.enum(BASEMAP_STYLES),
    fallbackColor: hexColorSchema,
    tone: z.enum(BASEMAP_TONES).optional(),
    labels: z.enum(BASEMAP_LABELS).optional(),
  }),
]);
export type Basemap = z.infer<typeof basemapSchema>;

/** Poster layouts, drawn by src/poster/layouts. */
export const LAYOUT_IDS = [
  'classic', // title band on top, map below it, legend and credits in a strip at the bottom
  'full-bleed', // map fills the poster, title on a card over it
  'swiss', // big line badge, heavy rules, a strict grid
  'framed', // map inside a wide frame, title in the frame
] as const;
export const layoutIdSchema = z.enum(LAYOUT_IDS);
export type LayoutId = z.infer<typeof layoutIdSchema>;

export const posterLayoutSchema = z.object({
  id: layoutIdSchema,
  paper: paperSizeSchema,
  orientation: orientationSchema,
});
export type PosterLayout = z.infer<typeof posterLayoutSchema>;

/** The poster's colors. */
export const paletteSchema = z.object({
  /** Paper (poster background, outside the map). */
  paper: hexColorSchema,
  /** Text: title, subtitle, labels. */
  ink: hexColorSchema,
  /** Frames, rules and other accents. */
  accent: hexColorSchema,
  /** Default stop dot fill and stroke. */
  stopFill: hexColorSchema,
  stopStroke: hexColorSchema,
});
export type Palette = z.infer<typeof paletteSchema>;

export const posterFontsSchema = z.object({ title: fontIdSchema, body: fontIdSchema });
export type PosterFonts = z.infer<typeof posterFontsSchema>;

export const posterTextSchema = z.object({
  title: z.string().max(POSTER_LIMITS.title),
  subtitle: z.string().max(POSTER_LIMITS.subtitle),
  /**
   * The Swiss layout's big badge. Missing or blank: automatic (the line's name, the lines'
   * shared letter, or their count; src/poster/content.ts lineBadgeText).
   */
  badgeText: z.string().max(POSTER_LIMITS.badge).optional(),
});
export type PosterText = z.infer<typeof posterTextSchema>;

/** Drawing defaults for routes and stops, in poster units. */
export const posterStyleSchema = z.object({
  /** Width of each route's line. */
  lineWidth: z.number().min(0.5).max(60),
  /** Gap between routes drawn side by side (transit-braid's spacing). */
  lineGap: z.number().min(0).max(60),
  /** The default stop dot. */
  dot: dotStyleSchema,
  /** Stop label text size. */
  labelSize: z.number().min(4).max(200),
});
export type PosterStyle = z.infer<typeof posterStyleSchema>;

/** A sticker's image: one of ours, or an upload stored in IndexedDB under `assetId`. */
export const stickerSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('builtin'), id: builtinStickerIdSchema }),
  z.object({
    kind: z.literal('upload'),
    assetId: localIdSchema,
    mime: uploadMimeTypeSchema,
    width: z.number().int().min(1).max(MAX_UPLOAD_DIMENSION),
    height: z.number().int().min(1).max(MAX_UPLOAD_DIMENSION),
  }),
]);
export type StickerSource = z.infer<typeof stickerSourceSchema>;

/**
 * A sticker on the poster. Position is its center as a fraction of the poster (0..1 across,
 * 0..1 down); size is its width as a fraction of the poster's width. Later stickers draw on top.
 */
export const stickerSchema = z.object({
  id: localIdSchema,
  source: stickerSourceSchema,
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  size: z.number().min(0.01).max(2),
  /** Degrees clockwise. */
  rotation: z.number().min(-360).max(360),
  /**
   * Mirrored left to right, in the sticker's own frame (before the rotation). Missing means
   * false. Version 1 flipped by copying the image instead; those copies are kept as they are.
   */
  flipX: z.boolean().optional(),
});
export type Sticker = z.infer<typeof stickerSchema>;

/** The map's view. Zoom is at POSTER_WIDTH_UNITS pixels wide (src/domain/paper.ts). */
export const posterViewSchema = z.object({
  center: lonLatSchema,
  zoom: z.number().min(0).max(22),
  /** Degrees clockwise from north. */
  bearing: z.number().min(-180).max(180),
});
export type PosterView = z.infer<typeof posterViewSchema>;

// --- The document ------------------------------------------------------------------------------

const isoDate = z.iso.datetime({ offset: true });

export const posterSchema = z
  .object({
    schemaVersion: z.literal(POSTER_SCHEMA_VERSION),
    id: localIdSchema,
    /** The poster's name in the "my posters" list. */
    name: z.string().max(POSTER_LIMITS.name),
    createdAt: isoDate,
    updatedAt: isoDate,
    /**
     * The networks the routes come from, in the order they were picked. Empty until a network is
     * picked. The last one is the one the editor shows (currentNetwork).
     */
    networks: z.array(posterNetworkSchema).max(POSTER_LIMITS.networks),
    routes: z.array(posterRouteSchema).max(POSTER_LIMITS.routes),
    stops: z.array(posterStopSchema).max(POSTER_LIMITS.stops),
    basemap: basemapSchema,
    layout: posterLayoutSchema,
    palette: paletteSchema,
    fonts: posterFontsSchema,
    /**
     * True once the user picked a font: a layout's own fonts (src/poster/layouts.ts) then no
     * longer replace them when the layout changes. Missing means false.
     */
    fontsChosenByUser: z.boolean().optional(),
    text: posterTextSchema,
    style: posterStyleSchema,
    stickers: z.array(stickerSchema).max(POSTER_LIMITS.stickers),
    view: posterViewSchema,
  })
  .refine(
    (p) => p.routes.reduce((n, r) => n + countPoints(r.geometry), 0) <= POSTER_LIMITS.points,
    {
      message: `The routes have more than ${POSTER_LIMITS.points} points in total`,
      path: ['routes'],
    },
  )
  .refine((p) => new Set(p.networks.map((n) => n.id)).size === p.networks.length, {
    message: 'A network appears twice',
    path: ['networks'],
  })
  .refine((p) => p.routes.every((r) => p.networks.some((n) => n.id === r.networkId)), {
    message: 'A route comes from a network that is not on the poster',
    path: ['routes'],
  })
  .refine((p) => new Set(p.routes.map((r) => r.id)).size === p.routes.length, {
    message: 'A route appears twice',
    path: ['routes'],
  })
  .refine((p) => new Set(p.stops.map((s) => s.id)).size === p.stops.length, {
    message: 'A stop appears twice',
    path: ['stops'],
  })
  .refine((p) => new Set(p.stickers.map((s) => s.id)).size === p.stickers.length, {
    message: 'A sticker appears twice',
    path: ['stickers'],
  });
export type Poster = z.infer<typeof posterSchema>;

/** The network the editor shows (the Network and Routes steps): the last one picked, or null. */
export function currentNetwork(poster: Pick<Poster, 'networks'>): PosterNetwork | null {
  return poster.networks.at(-1) ?? null;
}

/** Whether at least one of the poster's routes comes from network `networkId`. */
export function hasRoutesOf(poster: Pick<Poster, 'routes'>, networkId: string): boolean {
  return poster.routes.some((r) => r.networkId === networkId);
}

// --- Reading posters from outside ---------------------------------------------------------------

export type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

/** The fonts version 1 gave every new poster (a poster with others had them chosen). */
const V1_DEFAULT_FONTS = { title: 'bebas-neue', body: 'inter' } as const;

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Maps a list from an untrusted document, unless it is too long to be valid anyway. */
function mapList(value: unknown, max: number, step: (item: unknown) => unknown): unknown {
  return Array.isArray(value) && value.length <= max ? value.map(step) : value;
}

/**
 * Version 1 → 2. A stop hidden the old way (a `none` dot and its label off) becomes
 * `visible: false` with its dot and label back to the defaults (the poster's dot, label on), so
 * showing it again looks as it did. Other stops are visible. Stickers get `flipX: false`: a sticker
 * flipped in version 1 keeps its mirrored image. Fonts that differ from version 1's defaults were
 * the user's choice.
 */
function migrateV1(doc: Json): Json {
  const stops = mapList(doc['stops'], POSTER_LIMITS.stops, (stop) => {
    if (!isRecord(stop)) return stop;
    const { dot, label } = stop;
    const hidden =
      isRecord(dot) && dot['shape'] === 'none' && isRecord(label) && label['visible'] === false;
    return hidden
      ? { ...stop, visible: false, dot: null, label: { ...label, visible: true } }
      : { ...stop, visible: true };
  });
  const stickers = mapList(doc['stickers'], POSTER_LIMITS.stickers, (sticker) =>
    isRecord(sticker) ? { ...sticker, flipX: false } : sticker,
  );
  const fonts = doc['fonts'];
  const fontsChosenByUser =
    isRecord(fonts) &&
    (fonts['title'] !== V1_DEFAULT_FONTS.title || fonts['body'] !== V1_DEFAULT_FONTS.body);
  return { ...doc, schemaVersion: 2, stops, stickers, fontsChosenByUser };
}

/** The OpenFreeMap style closest to each Mapbox style that version 2 offered. */
const V2_MAPBOX_STYLES: ReadonlyMap<unknown, (typeof OPENFREEMAP_STYLES)[number]> = new Map([
  ['mapbox/light-v11', 'positron'],
  ['mapbox/dark-v11', 'dark'],
  ['mapbox/streets-v12', 'liberty'],
]);

/**
 * Version 2 → 3. A `mapbox` basemap becomes an `openfreemap` one with the closest style
 * (`positron` for a style we do not know). It keeps its fallback color and labels. It gets no
 * tone, so the style's default applies. Other basemaps do not change.
 */
function migrateV2(doc: Json): Json {
  const basemap = doc['basemap'];
  if (!isRecord(basemap) || basemap['kind'] !== 'mapbox') return { ...doc, schemaVersion: 3 };
  const { styleId, fallbackColor, labels } = basemap;
  const style = V2_MAPBOX_STYLES.get(styleId) ?? 'positron';
  const next: Json = { kind: 'openfreemap', style, fallbackColor };
  if (labels !== undefined) next['labels'] = labels;
  return { ...doc, schemaVersion: 3, basemap: next };
}

/**
 * The network version 4 gives the routes of a version-3 document with no network. The app could
 * not make such a document (a route needs a picked network), but a file edited by hand can be
 * one. The routes stay and the poster opens; the credit says the source is not known.
 */
export const UNKNOWN_NETWORK: PosterNetwork = {
  source: 'transitland',
  id: 'o-0-unknown',
  name: 'Unknown network',
  attribution: 'Transit data: source not recorded.',
};

/**
 * Version 3 → 4. `network` becomes `networks`: [network], or [] when it was null. Every route
 * gets that network's id. Routes without a network get UNKNOWN_NETWORK.
 */
function migrateV3(doc: Json): Json {
  const { network: old, ...rest } = doc;
  const routes = doc['routes'];
  const hasRoutes = Array.isArray(routes) && routes.length > 0;
  const network = old ?? (hasRoutes ? UNKNOWN_NETWORK : null);
  const networkId = isRecord(network) ? network['id'] : undefined;
  return {
    ...rest,
    schemaVersion: 4,
    networks: network === null ? [] : [network],
    routes: mapList(routes, POSTER_LIMITS.routes, (route) =>
      isRecord(route) ? { ...route, networkId } : route,
    ),
  };
}

/** One step per version: MIGRATIONS[v] moves a version-v document to v + 1. */
const MIGRATIONS: Readonly<Record<number, (doc: Json) => Json>> = {
  1: migrateV1,
  2: migrateV2,
  3: migrateV3,
};

/**
 * Moves an older document forward to the current version, one step at a time. Input is
 * untrusted: the steps only reshape what is there, and the schema checks the result.
 */
function migrate(input: unknown): ParseResult<unknown> {
  if (!isRecord(input)) {
    return { ok: false, error: 'Not a poster: expected a JSON object.' };
  }
  let doc = input;
  for (;;) {
    const version = doc['schemaVersion'];
    if (version === POSTER_SCHEMA_VERSION) return { ok: true, value: doc };
    if (typeof version === 'number' && version > POSTER_SCHEMA_VERSION) {
      return { ok: false, error: 'This poster was made by a newer version of Transit Life.' };
    }
    const step = typeof version === 'number' ? MIGRATIONS[version] : undefined;
    if (!step) return { ok: false, error: 'Not a poster: unknown or missing schemaVersion.' };
    doc = step(doc);
  }
}

/** Short, readable reason for a failed check (first few issues, with their paths). */
function describe(error: z.ZodError): string {
  const lines = error.issues.slice(0, 5).map((issue) => {
    const where = issue.path.length > 0 ? issue.path.join('.') : 'poster';
    return `${where}: ${issue.message}`;
  });
  const more = error.issues.length > 5 ? ` (and ${error.issues.length - 5} more)` : '';
  return `Not a valid poster. ${lines.join('; ')}${more}`;
}

/** Checks and upgrades an untrusted poster (IndexedDB, an imported file). Never throws. */
export function parsePoster(input: unknown): ParseResult<Poster> {
  const migrated = migrate(input);
  if (!migrated.ok) return migrated;
  const result = posterSchema.safeParse(migrated.value);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, error: describe(result.error) };
}

// --- The exported file --------------------------------------------------------------------------

/** Largest uploaded image inside an exported file, as base64 (about 4/3 of MAX_UPLOAD_BYTES). */
const MAX_ASSET_BASE64 = Math.ceil((MAX_UPLOAD_BYTES * 4) / 3) + 4;

/**
 * A poster exported as a JSON file: the document plus the bytes of its uploaded stickers, so the
 * file is complete on its own. Importing checks every image again (magic bytes, decode) before use.
 */
export const posterFileSchema = z.object({
  format: z.literal('transit-life-poster'),
  poster: z.unknown(),
  assets: z
    .array(
      z.object({
        id: localIdSchema,
        mime: uploadMimeTypeSchema,
        base64: z
          .string()
          .max(MAX_ASSET_BASE64)
          .regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Not base64'),
      }),
    )
    .max(POSTER_LIMITS.stickers),
});
export type PosterFile = Omit<z.infer<typeof posterFileSchema>, 'poster'> & { poster: Poster };

/** Checks an untrusted exported file: the envelope, then the poster inside it. Never throws. */
export function parsePosterFile(input: unknown): ParseResult<PosterFile> {
  const envelope = posterFileSchema.safeParse(input);
  if (!envelope.success) return { ok: false, error: 'Not a Transit Life poster file.' };
  const poster = parsePoster(envelope.data.poster);
  if (!poster.ok) return poster;
  return { ok: true, value: { ...envelope.data, poster: poster.value } };
}

// --- New posters --------------------------------------------------------------------------------

export const DEFAULT_PALETTE: Palette = {
  paper: '#f4f1ea',
  ink: '#1d1d1b',
  accent: '#1d1d1b',
  stopFill: '#ffffff',
  stopStroke: '#1d1d1b',
};

/** The background new posters get: OpenFreeMap's light style. */
export const DEFAULT_BASEMAP: Basemap = {
  kind: 'openfreemap',
  style: 'positron',
  fallbackColor: '#e9e5dc',
};

/** The keyless, tileless background tests use. */
export const PLAIN_BASEMAP: Basemap = { kind: 'plain', color: '#e9e5dc' };

/**
 * A new, empty poster: no networks yet, A3 portrait, classic layout, OpenFreeMap background.
 * Tests pass `basemap: PLAIN_BASEMAP` so nothing loads tiles.
 */
export function createPoster(options: { id?: string; now?: Date; basemap?: Basemap } = {}): Poster {
  const now = (options.now ?? new Date()).toISOString();
  return {
    schemaVersion: POSTER_SCHEMA_VERSION,
    id: options.id ?? newLocalId(),
    name: 'Untitled poster',
    createdAt: now,
    updatedAt: now,
    networks: [],
    routes: [],
    stops: [],
    basemap: options.basemap ?? DEFAULT_BASEMAP,
    layout: { id: 'classic', paper: 'A3', orientation: 'portrait' },
    palette: { ...DEFAULT_PALETTE },
    fonts: { title: 'bebas-neue', body: FONT_IDS[0] },
    fontsChosenByUser: false,
    text: { title: '', subtitle: '' },
    style: {
      lineWidth: 8,
      lineGap: 2,
      dot: { shape: 'circle', size: 11, fill: null, stroke: null },
      labelSize: 18,
    },
    stickers: [],
    view: { center: [13.405, 52.52], zoom: 11, bearing: 0 },
  };
}
