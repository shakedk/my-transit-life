// Every change the editor makes to a poster, as a pure function (poster in, new poster out).
// The store applies them with update(), so each is one undo step, and tests call them directly.
// They never break the schema: sizes are capped and numbers clamped here, and an edit that
// can't apply (over a cap, unknown id) returns the same poster object, which the store ignores.

import { mergePosterStops, removeRouteStops, stopLabels, toPosterNetwork } from '@/data/to-poster';
import type { Place } from '@/domain/area';
import type { HexColor, LonLat } from '@/domain/geo';
import type { NetworkSummary } from '@/domain/network';
import { posterUnits, type Orientation, type PaperSize } from '@/domain/paper';
import {
  currentNetwork,
  hasRoutesOf,
  isStopVisible,
  POSTER_LIMITS,
  type Basemap,
  type DotStyle,
  type LayoutId,
  type Palette,
  type Poster,
  type PosterFonts,
  type PosterNetwork,
  type PosterRoute,
  type PosterStop,
  type PosterStyle,
  type PosterView,
  type Sticker,
  type StopLabel,
} from '@/domain/poster';
import { countPoints } from '@/domain/geo';
import type { PosterSelection } from '@/poster/PosterView';
import { fitPosterView, mapBox } from '@/poster/fit';
import { isDesignedStyle, styleLandColor, tiledBasemap } from '@/map/basemaps';
import { fitView } from '@/map/view';
import { layoutFonts } from '@/poster/layouts';
import { nudgeLonLat, orderAlong } from './geo';
import { LOOKS, lookPalette, type Look } from './looks';

const close = (a: number, b: number): boolean => Math.abs(a - b) < 1e-9;

const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Number.isFinite(value) ? value : min));

// --- Text --------------------------------------------------------------------------------------

export function setName(poster: Poster, name: string): Poster {
  return { ...poster, name: name.slice(0, POSTER_LIMITS.name) };
}

export function setTitle(poster: Poster, title: string): Poster {
  return { ...poster, text: { ...poster.text, title: title.slice(0, POSTER_LIMITS.title) } };
}

export function setSubtitle(poster: Poster, subtitle: string): Poster {
  return {
    ...poster,
    text: { ...poster.text, subtitle: subtitle.slice(0, POSTER_LIMITS.subtitle) },
  };
}

/**
 * The Swiss layout's badge text (capped at POSTER_LIMITS.badge characters). Blank removes it, so
 * the badge goes back to its automatic text.
 */
export function setBadgeText(poster: Poster, badgeText: string): Poster {
  const { badgeText: _old, ...text } = poster.text;
  const next = badgeText.slice(0, POSTER_LIMITS.badge);
  return { ...poster, text: next.trim() === '' ? text : { ...text, badgeText: next } };
}

// --- Network and routes ------------------------------------------------------------------------

/** The name new posters get (createPoster); a poster still called this is renamed for its network. */
const DEFAULT_NAME = 'Untitled poster';

/** The text a network gives a poster: its city as the title, its name as subtitle and name. */
export interface NetworkText {
  title: string;
  subtitle: string;
  name: string;
}

/** What addNetwork writes for `network` ("Berlin, Germany" → title "Berlin"). */
export function networkText(network: NetworkSummary): NetworkText {
  const city = network.place?.split(',')[0]?.trim();
  const title = city || network.shortName || network.name;
  return {
    title: title.slice(0, POSTER_LIMITS.title),
    subtitle: (title === network.name ? '' : network.name).slice(0, POSTER_LIMITS.subtitle),
    name: network.name.slice(0, POSTER_LIMITS.name),
  };
}

const sameText = (a: string, b: string | null | undefined): boolean =>
  b !== null && b !== undefined && a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** Text the poster got from its network: empty, or equal to one of the network's `given` texts. */
const auto = (value: string, ...given: (string | null | undefined)[]): boolean =>
  value.trim() === '' || given.some((g) => sameText(value, g));

/**
 * The networks that stay when `networkId` is picked: those with routes on the poster, except
 * `networkId` itself (addNetwork puts it last). A network picked earlier with no routes goes:
 * the user moved on from it.
 */
function keptNetworks(poster: Poster, networkId: string): PosterNetwork[] {
  return poster.networks.filter((n) => n.id !== networkId && hasRoutesOf(poster, n.id));
}

/** Why `network` can't be picked, or null when it can. */
export function addNetworkProblem(
  poster: Poster,
  network: Pick<NetworkSummary, 'id'>,
): string | null {
  if (keptNetworks(poster, network.id).length >= POSTER_LIMITS.networks) {
    return `A poster can mix at most ${POSTER_LIMITS.networks} systems. Remove the lines of one first.`;
  }
  return null;
}

/**
 * Picks a network: the Network and Routes steps show it from now on (currentNetwork). Pass the
 * network with its full credit (the data layer's getNetwork/useNetwork; search results carry a
 * generic one), and the current network as a summary when known (`previous`). The rule:
 *   - the network goes last in `networks`; one already there moves last, with the fresh credit;
 *   - networks with no routes on the poster go (keptNetworks);
 *   - routes and stops of the other networks stay: a poster can mix up to
 *     POSTER_LIMITS.networks systems. Over the limit nothing changes (addNetworkProblem).
 * The title, subtitle and name follow the network (networkText) while they are empty or still
 * what the current network gave them; text the user wrote stays.
 */
export function addNetwork(
  poster: Poster,
  network: NetworkSummary,
  previous?: NetworkSummary | null,
): Poster {
  if (addNetworkProblem(poster, network) !== null) return poster;
  const next = { ...toPosterNetwork(network), name: network.name.slice(0, POSTER_LIMITS.name) };
  const current = currentNetwork(poster);
  const fresh = networkText(network);
  // What the current network gave the poster: from its summary, or (unknown) its stored name.
  const known = previous && previous.id === current?.id ? networkText(previous) : null;
  const oldName = current?.name ?? null;
  const title = auto(poster.text.title, known?.title, oldName) ? fresh.title : poster.text.title;
  const subtitle = auto(poster.text.subtitle, known?.subtitle, oldName)
    ? title === fresh.title
      ? fresh.subtitle
      : network.name
    : poster.text.subtitle;
  const name = auto(poster.name, DEFAULT_NAME, known?.name, oldName) ? fresh.name : poster.name;
  return {
    ...poster,
    name: name.slice(0, POSTER_LIMITS.name),
    networks: [...keptNetworks(poster, network.id), next],
    text: {
      title: title.slice(0, POSTER_LIMITS.title),
      subtitle: subtitle.slice(0, POSTER_LIMITS.subtitle),
    },
  };
}

/** The zoom a picked network is framed at, at most: the city around its first line. */
export const NETWORK_FRAME_MAX_ZOOM = 11;

/**
 * Frames the map on some places of the network (a line's stops) before any route is on the
 * poster, so a picked network shows its own city. Posters with routes are left alone.
 */
export function frameNetwork(poster: Poster, places: readonly LonLat[]): Poster {
  if (poster.routes.length > 0 || places.length === 0) return poster;
  const stops: PosterStop[] = places.map((position, i) => ({
    id: `frame-${i}`,
    name: '',
    position: [position[0], position[1]],
    routeIds: [],
    dot: null,
    label: { text: '', visible: false, offset: [0, 0], anchor: 'start' },
  }));
  const fitted = fitPosterView({ ...poster, stops });
  return setView(poster, { ...fitted, zoom: Math.min(fitted.zoom, NETWORK_FRAME_MAX_ZOOM) });
}

/**
 * Adds the system of a line the Lines step adds, when it is not on the poster yet (addNetwork).
 * Only the first system names the poster: its title becomes the picked place's name
 * (`placeName`) when addNetwork would have set it (the user wrote none); later systems leave the
 * title, subtitle and name alone. Over the systems limit nothing changes (addNetworkProblem).
 */
export function addLineSystem(
  poster: Poster,
  network: NetworkSummary,
  placeName?: string | null,
): Poster {
  if (poster.networks.some((n) => n.id === network.id)) return poster;
  const next = addNetwork(poster, network);
  if (next === poster) return poster;
  const first = !poster.networks.some((n) => hasRoutesOf(poster, n.id));
  if (!first) return { ...next, name: poster.name, text: poster.text };
  const place = placeName?.trim().slice(0, POSTER_LIMITS.title);
  if (!place || next.text.title === poster.text.title) return next;
  const renamed = next.name !== poster.name;
  return {
    ...next,
    name: renamed ? place.slice(0, POSTER_LIMITS.name) : next.name,
    text: { ...next.text, title: place },
  };
}

/** How much of a place with no extent the map shows, in km across, by kind. */
const PLACE_SPAN_KM: Readonly<Record<Place['kind'], number>> = {
  city: 16,
  town: 6,
  district: 5,
  neighbourhood: 3,
  region: 60,
};

/** The closest a picked place is framed at (a tiny neighbourhood still shows its streets). */
export const PLACE_FRAME_MAX_ZOOM = 15;

/**
 * Moves the map to a picked place: its extent fills the map box, or, with no extent, its
 * center with a span that suits its kind (PLACE_SPAN_KM). The bearing stays.
 */
export function framePlace(poster: Poster, place: Place): Poster {
  let points: [number, number][];
  if (place.bbox) {
    const [west, south, east, north] = place.bbox;
    points = [
      [west, south],
      [east, north],
    ];
  } else {
    const [lon, lat] = place.center;
    const halfKm = PLACE_SPAN_KM[place.kind] / 2;
    const dLat = halfKm / 111.32;
    const dLon = halfKm / (111.32 * Math.max(0.05, Math.cos((lat * Math.PI) / 180)));
    points = [
      [lon - dLon, lat - dLat],
      [lon + dLon, lat + dLat],
    ];
  }
  const view = fitView(points, mapBox(poster), {
    padding: 0,
    bearing: poster.view.bearing,
    maxZoom: PLACE_FRAME_MAX_ZOOM,
  });
  return view ? setView(poster, view) : poster;
}

/** Why `route` with `stops` can't be added, or null when it can. */
export function addRouteProblem(
  poster: Poster,
  route: PosterRoute,
  stops: readonly PosterStop[],
): string | null {
  if (poster.routes.some((r) => r.id === route.id)) return 'This route is already on the poster.';
  if (!poster.networks.some((n) => n.id === route.networkId)) {
    return 'This route’s network is not on the poster. Pick the network first.';
  }
  if (poster.routes.length >= POSTER_LIMITS.routes) {
    return `A poster can show at most ${POSTER_LIMITS.routes} routes.`;
  }
  const points = poster.routes.reduce((n, r) => n + countPoints(r.geometry), 0);
  if (points + countPoints(route.geometry) > POSTER_LIMITS.points) {
    return 'This route has too much detail to fit on the poster.';
  }
  // mergePosterStops stops adding at the cap: refuse rather than draw a route with stops missing.
  const merged = mergePosterStops(poster.stops, stops);
  const served = merged.filter((s) => s.routeIds.includes(route.id)).length;
  if (merged.length >= POSTER_LIMITS.stops && served < stops.length) {
    return `A poster can show at most ${POSTER_LIMITS.stops} stops.`;
  }
  return null;
}

/**
 * Adds a route and its stops (from the data layer's loadPosterRoute). A stop that is already on
 * the poster (same key, or the same station close by: an interchange) is shared: it gains this
 * route instead of a copy (mergePosterStops). New stops off the route's drawn line (a branch the
 * poster does not draw: the data layer's `offLineStopIds`, or stops already marked `offLine`)
 * start hidden and marked, and the Stops step offers to show them (offLineHiddenStops). The
 * first route also fits the map to it.
 */
export function addRoute(
  poster: Poster,
  route: PosterRoute,
  stops: readonly PosterStop[],
  offLineStopIds: readonly string[] = [],
): Poster {
  if (addRouteProblem(poster, route, stops) !== null) return poster;
  const offLine = new Set(offLineStopIds);
  const incoming = stops.map((stop) =>
    stop.offLine === true || offLine.has(stop.id)
      ? { ...stop, offLine: true, visible: false }
      : stop,
  );
  const next = {
    ...poster,
    routes: [...poster.routes, route],
    stops: mergePosterStops(poster.stops, incoming),
  };
  return poster.routes.length === 0 ? fitToRoutes(next) : next;
}

/**
 * Removes a route, and the stops only it served (removeRouteStops). When it was the last route
 * of its network, that network goes too, unless it is the current network (currentNetwork): the
 * Routes step still shows its routes, and a poster with no routes keeps its credit.
 */
export function removeRoute(poster: Poster, routeId: string): Poster {
  const route = poster.routes.find((r) => r.id === routeId);
  if (!route) return poster;
  const routes = poster.routes.filter((r) => r.id !== routeId);
  const unused =
    route.networkId !== currentNetwork(poster)?.id && !hasRoutesOf({ routes }, route.networkId);
  return {
    ...poster,
    networks: unused ? poster.networks.filter((n) => n.id !== route.networkId) : poster.networks,
    routes,
    stops: removeRouteStops(poster.stops, routeId),
  };
}

export function setRouteColor(poster: Poster, routeId: string, color: HexColor): Poster {
  if (!poster.routes.some((r) => r.id === routeId)) return poster;
  return {
    ...poster,
    routes: poster.routes.map((r) => (r.id === routeId ? { ...r, color } : r)),
  };
}

/** Recolors every route from `colors`, in order, cycling. */
export function applyRouteColors(poster: Poster, colors: readonly HexColor[]): Poster {
  if (colors.length === 0 || poster.routes.length === 0) return poster;
  return {
    ...poster,
    routes: poster.routes.map((r, i) => ({ ...r, color: colors[i % colors.length] ?? r.color })),
  };
}

/** The poster's stops that `routeId` serves, in riding order along the route. */
export function stopsOfRoute(poster: Poster, routeId: string): PosterStop[] {
  const route = poster.routes.find((r) => r.id === routeId);
  if (!route) return [];
  const stops = poster.stops.filter((s) => s.routeIds.includes(routeId));
  return orderAlong(route.geometry, stops, (s) => s.position);
}

// --- Stops -------------------------------------------------------------------------------------

/** Whether a stop is drawn (its `visible` flag; see isStopVisible). */
export function isStopShown(stop: PosterStop): boolean {
  return isStopVisible(stop);
}

export function isInterchange(stop: PosterStop): boolean {
  return stop.routeIds.length > 1;
}

function withStop(poster: Poster, stopId: string, edit: (stop: PosterStop) => PosterStop): Poster {
  const index = poster.stops.findIndex((s) => s.id === stopId);
  const stop = poster.stops[index];
  if (!stop) return poster;
  const stops = [...poster.stops];
  stops[index] = edit(stop);
  return { ...poster, stops };
}

function shownStop(stop: PosterStop, shown: boolean): PosterStop {
  if (shown === isStopShown(stop)) return stop;
  return { ...stop, visible: shown };
}

/** Shows or hides a stop (its dot and its label together; both keep their own settings). */
export function setStopShown(poster: Poster, stopId: string, shown: boolean): Poster {
  return withStop(poster, stopId, (stop) => shownStop(stop, shown));
}

export function setLabel(poster: Poster, stopId: string, patch: Partial<StopLabel>): Poster {
  return withStop(poster, stopId, (stop) => {
    const label = { ...stop.label, ...patch };
    return {
      ...stop,
      label: {
        ...label,
        text: label.text.slice(0, POSTER_LIMITS.label),
        offset: [clamp(label.offset[0], -5000, 5000), clamp(label.offset[1], -5000, 5000)],
      },
    };
  });
}

/** The offset that means "place automatically" (the renderer picks a free spot). */
export const AUTO_LABEL_OFFSET: [number, number] = [0, 0];

export function isAutoLabel(label: StopLabel): boolean {
  return label.offset[0] === 0 && label.offset[1] === 0;
}

/** A hand-placed offset: never exactly [0, 0], which would mean "automatic". */
export function manualOffset(x: number, y: number): [number, number] {
  return x === 0 && y === 0 ? [0.1, 0] : [x, y];
}

/** Where the map drew a label, as a hand-placed label stores it (PosterView onLabelsPlaced). */
export interface LabelSpot {
  offset: [number, number];
  anchor: StopLabel['anchor'];
}

/**
 * Turns a label into a hand-placed one where it is drawn now (`spot`, from the map), or to the
 * right of its dot when the map has not drawn it. Already hand-placed labels stay as they are.
 */
export function placeLabelByHand(poster: Poster, stopId: string, spot?: LabelSpot): Poster {
  const stop = poster.stops.find((s) => s.id === stopId);
  if (!stop || !isAutoLabel(stop.label)) return poster;
  const size = (stop.dot ?? poster.style.dot).size;
  const offset = spot ? manualOffset(...spot.offset) : manualOffset(size / 2 + 6, 0);
  return setLabel(poster, stopId, { offset, anchor: spot?.anchor ?? 'start' });
}

/** Lets the map place a label again (offset [0, 0]). */
export function resetLabelPlacement(poster: Poster, stopId: string): Poster {
  return setLabel(poster, stopId, { offset: [...AUTO_LABEL_OFFSET] });
}

export function setLabelVisible(poster: Poster, stopId: string, visible: boolean): Poster {
  return setLabel(poster, stopId, { visible });
}

export function setLabelText(poster: Poster, stopId: string, text: string): Poster {
  return setLabel(poster, stopId, { text });
}

/**
 * A stop's label as the data layer first made it: its name without the suffix its route's stops
 * share ("U Kurfürstendamm (Berlin)" → "U Kurfürstendamm"; stopLabels). For an interchange, the
 * shortest of its routes' versions.
 */
export function defaultLabelText(poster: Poster, stopId: string): string {
  const stop = poster.stops.find((s) => s.id === stopId);
  if (!stop) return '';
  let best = stop.name;
  for (const routeId of stop.routeIds) {
    const stops = poster.stops.filter((s) => s.routeIds.includes(routeId));
    const label = stopLabels(stops.map((s) => s.name))[stops.indexOf(stop)];
    if (label && label.length < best.length) best = label;
  }
  return best.slice(0, POSTER_LIMITS.label);
}

/** Renames a label; an empty name brings back its default (an empty label would draw nothing). */
export function renameLabel(poster: Poster, stopId: string, text: string): Poster {
  const next = text.trim() === '' ? defaultLabelText(poster, stopId) : text;
  const stop = poster.stops.find((s) => s.id === stopId);
  if (!stop || stop.label.text === next) return poster;
  return setLabel(poster, stopId, { text: next });
}

/** A stop's own dot style, or null to use the poster's default. */
export function setStopDot(poster: Poster, stopId: string, dot: DotStyle | null): Poster {
  return withStop(poster, stopId, (stop) => ({
    ...stop,
    dot: dot === null ? null : { ...dot, size: clamp(dot.size, 0, 100) },
  }));
}

export function moveStop(poster: Poster, stopId: string, position: LonLat): Poster {
  const lon = clamp(position[0], -180, 180);
  const lat = clamp(position[1], -90, 90);
  return withStop(poster, stopId, (stop) => ({ ...stop, position: [lon, lat] }));
}

/** Stops hidden because they are off their route's drawn line (see addRoute). */
export function offLineHiddenStops(poster: Pick<Poster, 'stops'>): PosterStop[] {
  return poster.stops.filter((stop) => stop.offLine === true && !isStopShown(stop));
}

/** Shows the stops addRoute hid for being off the drawn line (offLineHiddenStops). */
export function showOffLineStops(poster: Poster): Poster {
  if (offLineHiddenStops(poster).length === 0) return poster;
  return {
    ...poster,
    stops: poster.stops.map((stop) =>
      stop.offLine === true && !isStopShown(stop) ? { ...stop, visible: true } : stop,
    ),
  };
}

export const STOP_PRESETS = ['all', 'interchanges', 'ends', 'none'] as const;
export type StopPreset = (typeof STOP_PRESETS)[number];

/** The first and last stop of each route (or of one route), in riding order. */
function routeEnds(poster: Poster, routeId?: string): Set<string> {
  const ends = new Set<string>();
  for (const route of poster.routes) {
    if (routeId !== undefined && route.id !== routeId) continue;
    const ordered = stopsOfRoute(poster, route.id);
    const first = ordered[0];
    const last = ordered.at(-1);
    if (first) ends.add(first.id);
    if (last) ends.add(last.id);
  }
  return ends;
}

/**
 * Shows a set of stops and hides the rest: all of them, interchanges only, the ends only, or
 * none. With `routeId`, only that route's stops change; without it, every stop.
 */
export function applyStopPreset(poster: Poster, preset: StopPreset, routeId?: string): Poster {
  const ends = preset === 'ends' ? routeEnds(poster, routeId) : new Set<string>();
  let changed = false;
  const stops = poster.stops.map((stop) => {
    if (routeId !== undefined && !stop.routeIds.includes(routeId)) return stop;
    const shown =
      preset === 'all' ||
      (preset === 'interchanges' && isInterchange(stop)) ||
      (preset === 'ends' && ends.has(stop.id));
    const next = shownStop(stop, shown);
    if (next !== stop) changed = true;
    return next;
  });
  return changed ? { ...poster, stops } : poster;
}

// --- Style -------------------------------------------------------------------------------------

export function setBasemap(poster: Poster, basemap: Basemap): Poster {
  return { ...poster, basemap };
}

/**
 * Picks a layout. Its own fonts (layoutFonts) come with it, unless the user picked fonts
 * themselves (`fontsChosenByUser`, set by setFonts).
 */
export function setLayoutId(poster: Poster, id: LayoutId): Poster {
  const layout = { ...poster.layout, id };
  if (poster.fontsChosenByUser === true) return { ...poster, layout };
  return { ...poster, layout, fonts: layoutFonts(id) };
}

export function setPaper(poster: Poster, paper: PaperSize): Poster {
  return { ...poster, layout: { ...poster.layout, paper } };
}

export function setOrientation(poster: Poster, orientation: Orientation): Poster {
  return { ...poster, layout: { ...poster.layout, orientation } };
}

export function setPalette(poster: Poster, patch: Partial<Palette>): Poster {
  return { ...poster, palette: { ...poster.palette, ...patch } };
}

/**
 * A palette preset: the poster's colors, and the map color that suits them (the plain background,
 * or the fallback a street map shows while it loads).
 */
export function applyPalette(poster: Poster, palette: Palette, mapColor: HexColor): Poster {
  const current = poster.basemap;
  const basemap: Basemap =
    current.kind === 'plain'
      ? { kind: 'plain', color: mapColor }
      : {
          ...current,
          // Our styles have their own land color (from the palette for some of them).
          fallbackColor: isDesignedStyle(current.style)
            ? styleLandColor(current.style, palette)
            : mapColor,
        };
  return { ...poster, palette: { ...palette }, basemap };
}

const PALETTE_KEYS: readonly (keyof Palette)[] = [
  'paper',
  'ink',
  'accent',
  'stopFill',
  'stopStroke',
];
const same = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/**
 * Applies a look (looks.ts): its palette, its map (keeping the poster's place-name setting) and
 * its fonts, as the user's own fonts so a layout change keeps them. The lines keep their colors.
 */
export function applyLook(poster: Poster, look: Look): Poster {
  const { palette } = lookPalette(look);
  const labels = poster.basemap.kind === 'plain' ? undefined : poster.basemap.labels;
  const basemap: Basemap =
    look.map === 'plain'
      ? { kind: 'plain', color: palette.paper }
      : { ...tiledBasemap(look.map, palette), ...(labels ? { labels } : {}) };
  return setFonts({ ...poster, palette: { ...palette }, basemap }, look.fonts);
}

/** The look the poster has now: its palette, map and fonts are the look's. Null if none. */
export function currentLook(poster: Poster): Look | null {
  return (
    LOOKS.find((look) => {
      const { palette } = lookPalette(look);
      const colors = PALETTE_KEYS.every((key) => same(palette[key], poster.palette[key]));
      const map =
        look.map === 'plain'
          ? poster.basemap.kind === 'plain' && same(poster.basemap.color, palette.paper)
          : poster.basemap.kind === 'openfreemap' && poster.basemap.style === look.map;
      const fonts =
        poster.fonts.title === look.fonts.title && poster.fonts.body === look.fonts.body;
      return colors && map && fonts;
    }) ?? null
  );
}

/** The user picks a font: from now on, a layout change keeps the poster's fonts. */
export function setFonts(poster: Poster, patch: Partial<PosterFonts>): Poster {
  return { ...poster, fonts: { ...poster.fonts, ...patch }, fontsChosenByUser: true };
}

/** Back to the layout's own fonts; layout changes bring theirs again. */
export function applyLayoutFonts(poster: Poster): Poster {
  return { ...poster, fonts: layoutFonts(poster.layout.id), fontsChosenByUser: false };
}

/** True when the poster has its layout's own fonts. */
export function hasLayoutFonts(poster: Poster): boolean {
  const fonts = layoutFonts(poster.layout.id);
  return poster.fonts.title === fonts.title && poster.fonts.body === fonts.body;
}

export function setStyle(poster: Poster, patch: Partial<PosterStyle>): Poster {
  const style = { ...poster.style, ...patch };
  return {
    ...poster,
    style: {
      lineWidth: clamp(style.lineWidth, 0.5, 60),
      lineGap: clamp(style.lineGap, 0, 60),
      dot: { ...style.dot, size: clamp(style.dot.size, 0, 100) },
      labelSize: clamp(style.labelSize, 4, 200),
    },
  };
}

/**
 * Sets the map view. A view equal to the current one (a map reporting where it already is, as
 * maps do when they mount) changes nothing, so it makes no undo step and no unsaved change.
 */
export function setView(poster: Poster, view: PosterView): Poster {
  const next: PosterView = {
    center: [clamp(view.center[0], -180, 180), clamp(view.center[1], -90, 90)],
    zoom: clamp(view.zoom, 0, 22),
    bearing: clamp(view.bearing, -180, 180),
  };
  const now = poster.view;
  if (
    close(now.center[0], next.center[0]) &&
    close(now.center[1], next.center[1]) &&
    close(now.zoom, next.zoom) &&
    close(now.bearing, next.bearing)
  ) {
    return poster;
  }
  return { ...poster, view: next };
}

/**
 * Centers and zooms the map on some of the poster's routes (all of them when `routeIds` is empty
 * or left out), inside the layout's real map box with room for labels (the renderer's
 * fitPosterView). Nothing changes when there are no routes.
 */
export function fitToRoutes(poster: Poster, routeIds?: readonly string[]): Poster {
  if (poster.routes.length === 0) return poster;
  return setView(poster, fitPosterView(poster, { routeIds }));
}

/**
 * True when the map shows what "fit to routes" would show (within a rounding of the zoom and a
 * few poster units of the center): the user has not panned or zoomed away from it.
 */
export function isFittedView(poster: Poster): boolean {
  if (poster.routes.length === 0) return true;
  const fitted = fitPosterView(poster);
  const now = poster.view;
  if (Math.abs(fitted.zoom - now.zoom) > 0.02) return false;
  // Center distance in poster units at this zoom (Web Mercator, 512-px tiles).
  const scale = 512 * 2 ** now.zoom;
  const lat = (now.center[1] * Math.PI) / 180;
  const dx = ((fitted.center[0] - now.center[0]) / 360) * scale;
  const dy = (((fitted.center[1] - now.center[1]) / 360) * scale) / Math.cos(lat);
  return Math.hypot(dx, dy) < 4;
}

// --- Stickers ----------------------------------------------------------------------------------

export function addSticker(poster: Poster, sticker: Sticker): Poster {
  if (poster.stickers.length >= POSTER_LIMITS.stickers) return poster;
  if (poster.stickers.some((s) => s.id === sticker.id)) return poster;
  return { ...poster, stickers: [...poster.stickers, clampSticker(sticker)] };
}

function clampSticker(sticker: Sticker): Sticker {
  const rotation = clamp(sticker.rotation, -360, 360);
  return {
    ...sticker,
    x: clamp(sticker.x, 0, 1),
    y: clamp(sticker.y, 0, 1),
    size: clamp(sticker.size, 0.01, 2),
    rotation: Math.round(rotation * 10) / 10,
  };
}

export function updateSticker(
  poster: Poster,
  stickerId: string,
  patch: Partial<Omit<Sticker, 'id'>>,
): Poster {
  const index = poster.stickers.findIndex((s) => s.id === stickerId);
  const sticker = poster.stickers[index];
  if (!sticker) return poster;
  const stickers = [...poster.stickers];
  stickers[index] = clampSticker({ ...sticker, ...patch });
  return { ...poster, stickers };
}

export function removeSticker(poster: Poster, stickerId: string): Poster {
  if (!poster.stickers.some((s) => s.id === stickerId)) return poster;
  return { ...poster, stickers: poster.stickers.filter((s) => s.id !== stickerId) };
}

export const Z_MOVES = ['front', 'forward', 'backward', 'back'] as const;
export type ZMove = (typeof Z_MOVES)[number];

/** Moves a sticker up or down the stack (later stickers draw on top). */
export function reorderSticker(poster: Poster, stickerId: string, move: ZMove): Poster {
  const from = poster.stickers.findIndex((s) => s.id === stickerId);
  const sticker = poster.stickers[from];
  if (!sticker) return poster;
  const last = poster.stickers.length - 1;
  const to =
    move === 'front'
      ? last
      : move === 'back'
        ? 0
        : move === 'forward'
          ? Math.min(last, from + 1)
          : Math.max(0, from - 1);
  if (to === from) return poster;
  const stickers = poster.stickers.filter((s) => s.id !== stickerId);
  stickers.splice(to, 0, sticker);
  return { ...poster, stickers };
}

// --- Selection ---------------------------------------------------------------------------------

/** The selection if it still points at something on the poster, else null. */
export function validSelection(
  poster: Poster,
  selection: PosterSelection | null,
): PosterSelection | null {
  if (!selection) return null;
  switch (selection.kind) {
    case 'route':
      return poster.routes.some((r) => r.id === selection.id) ? selection : null;
    case 'stop':
    case 'label':
      return poster.stops.some((s) => s.id === selection.id) ? selection : null;
    case 'sticker':
      return poster.stickers.some((s) => s.id === selection.id) ? selection : null;
    default:
      return null;
  }
}

/**
 * Moves the selected item by (dx, dy) poster units: a sticker across the poster, a label from its
 * stop, a stop on the map. Routes don't move. An automatic label starts from where the map drew
 * it (`spots`, from PosterView's onLabelsPlaced), so it does not jump.
 */
export function nudgeSelection(
  poster: Poster,
  selection: PosterSelection | null,
  dx: number,
  dy: number,
  spots?: ReadonlyMap<string, LabelSpot>,
): Poster {
  if (!selection) return poster;
  switch (selection.kind) {
    case 'sticker': {
      const sticker = poster.stickers.find((s) => s.id === selection.id);
      if (!sticker) return poster;
      const size = posterUnits(poster.layout.paper, poster.layout.orientation);
      return updateSticker(poster, sticker.id, {
        x: sticker.x + dx / size.width,
        y: sticker.y + dy / size.height,
      });
    }
    case 'label': {
      const placed = placeLabelByHand(poster, selection.id, spots?.get(selection.id));
      const stop = placed.stops.find((s) => s.id === selection.id);
      if (!stop) return poster;
      return setLabel(placed, stop.id, {
        offset: manualOffset(stop.label.offset[0] + dx, stop.label.offset[1] + dy),
      });
    }
    case 'stop': {
      const stop = poster.stops.find((s) => s.id === selection.id);
      if (!stop) return poster;
      return moveStop(poster, stop.id, nudgeLonLat(stop.position, dx, dy, poster.view));
    }
    default:
      return poster;
  }
}

/**
 * Removes or hides the selected item (the Delete key): a sticker or a route is removed, a stop
 * is hidden, a label is turned off. Undo brings any of them back.
 */
export function deleteSelection(poster: Poster, selection: PosterSelection | null): Poster {
  if (!selection) return poster;
  switch (selection.kind) {
    case 'sticker':
      return removeSticker(poster, selection.id);
    case 'route':
      return removeRoute(poster, selection.id);
    case 'stop':
      return setStopShown(poster, selection.id, false);
    case 'label':
      return setLabelVisible(poster, selection.id, false);
    default:
      return poster;
  }
}
