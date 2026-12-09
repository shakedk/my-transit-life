'use client';
// The poster's map, in the browser only (PosterView loads it with next/dynamic, ssr: false).
//
//   [ background ]  plain: the container's color · openfreemap/mapbox: a passive street map
//   [ deck.gl    ]  routes side by side (transit-braid), snapped stop markers, labels
//
// deck.gl owns the camera and every gesture, for every background; the street map just follows
// (tiled-basemap.ts). The view comes from the document; panning and zooming update a local view
// and report it with onViewChange when the gesture settles. Dragging a label or a stop shows a
// live preview here and reports the result with onLabelMove / onStopMove: the map never edits
// the document itself.

import type { PickingInfo } from '@deck.gl/core';
import { MapView } from '@deck.gl/core';
import DeckGL from '@deck.gl/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { RoutesInput } from 'transit-braid';
import type { LonLat } from '@/domain/geo';
import { POSTER_WIDTH_UNITS } from '@/domain/paper';
import {
  isStopVisible,
  type Basemap,
  type Poster,
  type PosterView,
  type StopLabel,
} from '@/domain/poster';
import type { LabelPlacement, MapStatus, PosterCallbacks, PosterSelection } from '@/poster/types';
import type { BasemapLabels, BasemapTone } from './basemap-style';
import { basemapLabels, basemapTone, type OpenFreeMapStyle } from './basemaps';
import type { LabelObstacle } from './box-grid';
import { braidProblem, braidRoutesFor, routeLine } from './braid-input';
import type { LaneSnapshot } from './lanes';
import { nearestOnLine } from './geo-math';
import { dragDelta, stopEvent } from './gestures';
import { KeyedCache } from './keyed-cache';
import { centeredOffset, isAutoOffset, type PlacedLabel } from './labels';
import {
  casingFor,
  createPosterLayers,
  isBraidError,
  labelStyleFor,
  layerStops,
  pixelStyle,
  routeColorLookup,
} from './layers';
import {
  MIN_EDITOR_LABEL_PX,
  MIN_LABEL_PX,
  pickedKind,
  placedLabelOf,
  type BraidStatus,
} from './PosterBraidLayer';
import { createTiledBasemap, type BasemapHandle } from './tiled-basemap';
import { fromDeckViewState, sameView, toDeckViewState, type DeckViewState } from './view';

export interface PosterMapProps extends PosterCallbacks {
  poster: Poster;
  /** The map box, CSS pixels. */
  width: number;
  height: number;
  /** The whole poster's CSS width: sets the zoom and the size of a poster unit. */
  posterWidth: number;
  /** The color behind the routes (basemaps.ts basemapBackground). */
  mapBackground: string;
  /** A token Mapbox accepted (mapbox-token.ts), or null. */
  mapboxToken: string | null;
  /** The token is still being checked: wait before drawing a Mapbox map. */
  mapboxPending?: boolean | undefined;
  /** Why a Mapbox map cannot draw (reported as the basemap error), when it cannot. */
  mapboxProblem?: string | null | undefined;
  interactive: boolean;
  selection: PosterSelection | null;
  /** False until the poster's fonts have loaded: labels wait for them. */
  fontsReady: boolean;
  /** Stickers and cards over the map (src/poster/label-obstacles.ts): labels avoid them. */
  labelObstacles?: readonly LabelObstacle[] | undefined;
  onStatus?: ((status: MapStatus) => void) | undefined;
}

/** A drag in progress: the preview the map draws until the pointer is released. */
type Drag =
  | {
      kind: 'label';
      stopId: string;
      start: [number, number];
      offset: [number, number];
      anchor: StopLabel['anchor'];
    }
  | { kind: 'stop'; stopId: string; grab: [number, number]; position: LonLat };

/** Quiet time after a gesture before the view is reported (one report per gesture). */
const VIEW_SETTLE_MS = 250;
/** A drag shorter than this (CSS px) is a click. */
const CLICK_SLOP_PX = 3;
/** A dropped stop slides onto its line if the line is this close (meters); else it stays. */
const STOP_SNAP_M = 3000;

/**
 * Where a dropped stop is stored: the nearest point of its own routes' drawn lines (where its
 * dot is drawn anyway, as dots sit on their lines), or where it was dropped when none is near.
 */
export function dropPosition(
  position: LonLat,
  routeIds: readonly string[],
  routes: Poster['routes'],
): LonLat {
  let best: { point: LonLat; distance: number } | null = null;
  for (const route of routes) {
    if (!routeIds.includes(route.id)) continue;
    const line = routeLine(route);
    const near = line ? nearestOnLine(line, position) : null;
    if (near && near.distance <= STOP_SNAP_M && (!best || near.distance < best.distance))
      best = { point: near.point, distance: near.distance };
  }
  return best ? best.point : position;
}

const MAP_VIEW = new MapView({ id: 'map', repeat: false });
const colorLookups = new KeyedCache<ReturnType<typeof routeColorLookup>>(16);

const round6 = (v: number): number => Math.round(v * 1e6) / 1e6;
const round1 = (v: number): number => Math.round(v * 10) / 10;

/** The tiled background as plain values (so effects can depend on them exactly). */
function tiledParts(basemap: Basemap): {
  ofm: OpenFreeMapStyle | null;
  mapbox: string | null;
  tone: BasemapTone;
  labels: BasemapLabels;
} {
  const tone = basemapTone(basemap);
  const labels = basemapLabels(basemap);
  if (basemap.kind === 'openfreemap') return { ofm: basemap.style, mapbox: null, tone, labels };
  if (basemap.kind === 'mapbox') return { ofm: null, mapbox: basemap.styleId, tone, labels };
  return { ofm: null, mapbox: null, tone, labels };
}

interface BasemapState {
  key: string | null;
  ready: boolean;
  error: string | null;
}

/** The street map behind deck.gl, following `deckView`. Its state's key is null when plain. */
function useTiledBasemap(
  box: React.RefObject<HTMLDivElement | null>,
  basemap: Basemap,
  paper: string,
  token: string | null,
  deckView: DeckViewState,
  width: number,
  height: number,
  mapboxPending: boolean,
  mapboxProblem: string | null,
): BasemapState {
  const { ofm, mapbox, tone, labels } = tiledParts(basemap);
  // Only the faded tone washes toward the paper: other tones keep their map when it changes.
  const paperKey = tone === 'faded' ? paper : '';
  const key = ofm
    ? `ofm:${ofm}:${tone}:${labels}:${paperKey}`
    : mapbox && !mapboxPending
      ? `mapbox:${mapbox}:${labels}:${token ? 'token' : 'none'}`
      : null;
  const problemRef = useRef(mapboxProblem);
  useLayoutEffect(() => {
    problemRef.current = mapboxProblem;
  }, [mapboxProblem]);
  const paperRef = useRef(paper);
  useLayoutEffect(() => {
    paperRef.current = paper;
  }, [paper]);
  const [state, setState] = useState<BasemapState>({ key: null, ready: false, error: null });
  const handle = useRef<BasemapHandle | null>(null);
  const viewRef = useRef(deckView);
  useLayoutEffect(() => {
    viewRef.current = deckView;
    handle.current?.jumpTo(deckView);
  }, [deckView]);
  useEffect(() => {
    if (width > 0 && height > 0) handle.current?.resize();
  }, [width, height]);
  useEffect(() => {
    const el = box.current;
    const tiled: Exclude<Basemap, { kind: 'plain' }> | null = ofm
      ? { kind: 'openfreemap', style: ofm, fallbackColor: '#e9e5dc', tone, labels }
      : mapbox
        ? { kind: 'mapbox', styleId: mapbox, fallbackColor: '#e9e5dc', labels }
        : null;
    if (!el || !key || !tiled) return undefined;
    let cancelled = false;
    let created: BasemapHandle | null = null;
    const report = (patch: Partial<BasemapState>) => {
      if (cancelled) return;
      setState((s) => {
        const base = s.key === key ? s : { key, ready: false, error: null };
        const next = { ...base, ...patch };
        // Idle fires after every move: keep the same state object when nothing changed.
        return next.key === s.key && next.ready === s.ready && next.error === s.error ? s : next;
      });
    };
    createTiledBasemap(el, tiled, {
      token,
      paper: paperRef.current,
      view: viewRef.current,
      onError: (message) => report({ error: message }),
      onReady: () => report({ ready: true, error: null }),
    })
      .then((map) => {
        if (cancelled) {
          map?.remove();
          return;
        }
        created = map;
        handle.current = map;
        map?.jumpTo(viewRef.current);
        if (!map)
          report({ error: problemRef.current ?? 'No Mapbox token: showing the fallback color' });
      })
      .catch((error: unknown) =>
        report({ error: error instanceof Error ? error.message : String(error) }),
      );
    return () => {
      cancelled = true;
      created?.remove();
      handle.current = null;
    };
  }, [box, key, ofm, mapbox, tone, labels, token]);
  return state.key === key ? state : { key, ready: false, error: null };
}

export default function PosterMap(props: PosterMapProps) {
  const {
    poster,
    width,
    height,
    posterWidth,
    mapBackground,
    mapboxToken,
    interactive,
    selection,
    fontsReady,
    labelObstacles,
  } = props;
  const pxPerUnit = Math.max(1e-3, posterWidth / POSTER_WIDTH_UNITS);

  // The latest props, for the deck handlers (created once) and timers: never stale callbacks.
  const latest = useRef<PosterMapProps>(props);
  useLayoutEffect(() => {
    latest.current = props;
  });

  // --- View ----------------------------------------------------------------------------------
  // `view` is the local, unrounded view; it follows the document's when that changes from
  // outside (undo, fit to routes, another panel).
  const [view, setView] = useState<PosterView>(poster.view);
  const [docView, setDocView] = useState<PosterView>(poster.view);
  if (docView !== poster.view) {
    setDocView(poster.view);
    if (!sameView(poster.view, view)) setView(poster.view);
  }
  const deckView: DeckViewState = useMemo(
    () => toDeckViewState(view, posterWidth),
    [view, posterWidth],
  );

  const interacting = useRef(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const viewRef = useRef(view);
  useLayoutEffect(() => {
    viewRef.current = view;
  }, [view]);
  const reportView = useCallback(() => {
    if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    settleTimer.current = setTimeout(() => {
      settleTimer.current = null;
      if (interacting.current) return;
      const { posterWidth: w, poster: p, onViewChange } = latest.current;
      const next = fromDeckViewState(toDeckViewState(viewRef.current, w), w);
      if (!sameView(next, p.view)) onViewChange?.(next);
    }, VIEW_SETTLE_MS);
  }, []);
  useEffect(
    () => () => {
      if (settleTimer.current !== null) clearTimeout(settleTimer.current);
    },
    [],
  );
  const onViewStateChange = useCallback(
    ({ viewState }: { viewState: unknown }) => {
      if (typeof viewState !== 'object' || viewState === null) return;
      if (!('longitude' in viewState) || !('latitude' in viewState) || !('zoom' in viewState))
        return;
      const { longitude, latitude, zoom } = viewState;
      const bearing = 'bearing' in viewState ? viewState.bearing : 0;
      if (typeof longitude !== 'number' || typeof latitude !== 'number' || typeof zoom !== 'number')
        return;
      const w = Math.max(1, latest.current.posterWidth);
      const next: PosterView = {
        center: [longitude, latitude],
        zoom: zoom - Math.log2(w / POSTER_WIDTH_UNITS),
        bearing: typeof bearing === 'number' ? bearing : 0,
      };
      viewRef.current = next;
      setView(next);
      reportView();
    },
    [reportView],
  );
  // Only a held pointer (a drag, a pinch) holds the report back. deck.gl also flags a wheel or
  // key zoom as zooming and panning, and clears that only when its smooth transition ends; but
  // this map's view state is controlled and carries no transition, so no transition runs and the
  // flags stay set: waiting for them lost every later view change (the export then printed the
  // old view). The settle timer already waits for the zoom to stop.
  const onInteractionStateChange = useCallback(
    (state: { isDragging?: boolean }) => {
      interacting.current = Boolean(state.isDragging);
      if (!interacting.current) reportView();
    },
    [reportView],
  );

  // --- Street background ----------------------------------------------------------------------
  const basemapBox = useRef<HTMLDivElement>(null);
  const basemap = useTiledBasemap(
    basemapBox,
    poster.basemap,
    poster.palette.paper,
    mapboxToken,
    deckView,
    width,
    height,
    props.mapboxPending ?? false,
    props.mapboxProblem ?? null,
  );
  const tiled = poster.basemap.kind !== 'plain';

  // --- Layers ---------------------------------------------------------------------------------
  const routes = braidRoutesFor(poster.routes);
  const colorKey = poster.routes.map((r) => `${r.id}=${r.color}`).join('|');
  const colorOf = colorLookups.get(colorKey, () => routeColorLookup(poster.routes));

  const [braidError, setBraidError] = useState<{ routes: RoutesInput; message: string } | null>(
    null,
  );
  const problem = useMemo(() => braidProblem(routes), [routes]);
  const braidIssue =
    problem ?? (braidError && braidError.routes === routes ? braidError.message : null);
  const [routesDrawn, setRoutesDrawn] = useState<{ routes: RoutesInput; lines: number } | null>(
    null,
  );
  const [labelsHidden, setLabelsHidden] = useState(0);

  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const updateDrag = useCallback((next: Drag | null) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

  const { stops: docStops, style, palette, fonts } = poster;
  const baseStops = useMemo(
    () => layerStops(docStops, style, palette, pxPerUnit),
    [docStops, style, palette, pxPerUnit],
  );
  const stops = useMemo(() => {
    if (!drag) return baseStops;
    return baseStops.map((s) => {
      if (s.id !== drag.stopId) return s;
      if (drag.kind === 'stop') return { ...s, position: drag.position };
      return { ...s, label: { ...s.label, offset: drag.offset, anchor: drag.anchor } };
    });
  }, [baseStops, drag]);

  const px = useMemo(() => pixelStyle(style, pxPerUnit), [style, pxPerUnit]);
  const labelStyle = useMemo(
    () => (fontsReady ? labelStyleFor(fonts, palette, mapBackground, px.labelSize) : null),
    [fontsReady, fonts, palette, mapBackground, px.labelSize],
  );
  // Labels are placed in the document's view (not mid-gesture), as the export will place them.
  const labelFrame = useMemo(
    () => ({ ...toDeckViewState(poster.view, posterWidth), width, height }),
    [poster.view, posterWidth, width, height],
  );
  const basemapKind = poster.basemap.kind;
  const casing = useMemo(
    () => casingFor(basemapKind, mapBackground, px),
    [basemapKind, mapBackground, px],
  );
  const selectedStopId =
    selection && (selection.kind === 'stop' || selection.kind === 'label') ? selection.id : null;

  // Pointer handlers, on the Deck itself (a layer's own handlers would run first; ours are the
  // only ones). They run before deck.gl's map controller: stopEvent() keeps it from panning.
  const unit = useCallback((): number => latest.current.posterWidth / POSTER_WIDTH_UNITS, []);
  const onDragStart = useCallback(
    (info: PickingInfo, event: unknown) => {
      // A drag whose end never came (a touch pan cancelled by a second finger): forget it, so
      // this gesture does not move the old label or stop.
      if (dragRef.current) updateDrag(null);
      const picked = pickedKind(info);
      const cb = latest.current;
      if (picked?.kind === 'label' && cb.onLabelMove) {
        const placed = placedLabelOf(info);
        if (!placed) return;
        const u = unit();
        // A dragged label is the user's: centered on its offset, so convert without a jump.
        const start = centeredOffset(placed, cb.poster.style.labelSize * u);
        updateDrag({
          kind: 'label',
          stopId: picked.id,
          start,
          offset: [start[0] / u, start[1] / u],
          anchor: placed.anchor,
        });
        stopEvent(event);
      } else if (picked?.kind === 'stop' && cb.onStopMove && info.coordinate) {
        const stop = cb.poster.stops.find((s) => s.id === picked.id);
        if (!stop) return;
        const [x = 0, y = 0] = info.coordinate;
        updateDrag({
          kind: 'stop',
          stopId: picked.id,
          grab: [stop.position[0] - x, stop.position[1] - y],
          position: stop.position,
        });
        stopEvent(event);
      }
    },
    [unit, updateDrag],
  );
  const onDrag = useCallback(
    (info: PickingInfo, event: unknown) => {
      const current = dragRef.current;
      if (!current) return;
      if (current.kind === 'label') {
        const u = unit();
        const [dx, dy] = dragDelta(event);
        updateDrag({
          ...current,
          offset: [(current.start[0] + dx) / u, (current.start[1] + dy) / u],
        });
      } else if (info.coordinate) {
        const [x = 0, y = 0] = info.coordinate;
        const lon = Math.max(-180, Math.min(180, x + current.grab[0]));
        const lat = Math.max(-85, Math.min(85, y + current.grab[1]));
        updateDrag({ ...current, position: [lon, lat] });
      }
      stopEvent(event);
    },
    [unit, updateDrag],
  );
  const onDragEnd = useCallback(
    (_info: PickingInfo, event: unknown) => {
      const current = dragRef.current;
      if (!current) return;
      const cb = latest.current;
      const [dx, dy] = dragDelta(event);
      const moved = Math.hypot(dx, dy) >= CLICK_SLOP_PX;
      if (current.kind === 'label') {
        cb.onSelect?.({ kind: 'label', id: current.stopId });
        if (moved) {
          let offset: [number, number] = [round1(current.offset[0]), round1(current.offset[1])];
          if (isAutoOffset(offset)) offset = [0.1, 0];
          cb.onLabelMove?.(current.stopId, offset, current.anchor);
        }
      } else {
        cb.onSelect?.({ kind: 'stop', id: current.stopId });
        const stop = cb.poster.stops.find((s) => s.id === current.stopId);
        if (moved && stop) {
          // Stops slide along their line: store the spot the dot is drawn at.
          const [lon, lat] = dropPosition(current.position, stop.routeIds, cb.poster.routes);
          cb.onStopMove?.(current.stopId, [round6(lon), round6(lat)]);
        }
      }
      updateDrag(null);
      stopEvent(event);
    },
    [updateDrag],
  );
  const onClick = useCallback((info: PickingInfo) => {
    latest.current.onSelect?.(pickedKind(info));
  }, []);

  // Where the labels were drawn, reported in poster units as a hand-placed label would store
  // them (the layer hands them over while it renders; an effect reports them).
  const [placedLabels, setPlacedLabels] = useState<readonly PlacedLabel[] | null>(null);
  useEffect(() => {
    const cb = latest.current;
    if (!placedLabels || !cb.onLabelsPlaced) return;
    const u = unit();
    const size = cb.poster.style.labelSize * u;
    const out = new Map<string, LabelPlacement>();
    for (const label of placedLabels) {
      const [x, y] = centeredOffset(label, size);
      out.set(label.stopId, {
        offset: [round1(x / u), round1(y / u)],
        anchor: label.anchor,
        auto: label.auto,
      });
    }
    cb.onLabelsPlaced(out);
  }, [placedLabels, unit]);

  // The lanes braid drew, handed to the editor for the export (an effect reports them).
  const [lanes, setLanes] = useState<LaneSnapshot | null>(null);
  useEffect(() => {
    if (lanes) latest.current.onLanes?.(lanes);
  }, [lanes]);

  const onBraidResult = useCallback(
    (status: BraidStatus) => {
      setRoutesDrawn({ routes, lines: status.lines });
      if (status.lanes) setLanes(status.lanes);
    },
    [routes],
  );

  const layers = useMemo(
    () =>
      createPosterLayers({
        routes,
        colorOf,
        stops,
        px,
        pxPerUnit,
        labelStyle,
        labelFrame,
        labelObstacles,
        casing,
        braidProblem: braidIssue,
        selectedStopId,
        interactive,
        onBraidResult,
        onLabelsHidden: setLabelsHidden,
        onLabelsPlaced: setPlacedLabels,
        // In the editor, labels too small to read are still drawn (faintly legible, and they
        // can be grabbed); the status says they are too small. Thumbnails leave them out.
        minLabelPx: interactive ? MIN_EDITOR_LABEL_PX : MIN_LABEL_PX,
      }),
    [
      routes,
      colorOf,
      stops,
      px,
      pxPerUnit,
      labelStyle,
      labelFrame,
      labelObstacles,
      casing,
      braidIssue,
      selectedStopId,
      interactive,
      onBraidResult,
    ],
  );

  const onError = useCallback(
    (error: Error, layer?: { id: string } | null) => {
      // Only braid's own failure means "draw plain lines": not a label or marker sublayer.
      if (isBraidError(layer)) setBraidError({ routes, message: error.message });
    },
    [routes],
  );

  // --- Status ---------------------------------------------------------------------------------
  const drawn = routesDrawn && routesDrawn.routes === routes ? routesDrawn.lines : 0;
  const basemapDone = !tiled || basemap.ready || basemap.error !== null;
  const routesDone = routes.features.length === 0 || drawn > 0 || braidIssue !== null;
  const hasLabels = useMemo(
    () =>
      docStops.some((s) => isStopVisible(s) && s.label.visible && s.label.text.trim().length > 0),
    [docStops],
  );
  const labelsTooSmall = hasLabels && px.labelSize < MIN_LABEL_PX;
  const status: MapStatus = useMemo(
    () => ({
      state: basemapDone && routesDone ? 'ready' : 'loading',
      routesDrawn: braidIssue ? 0 : drawn,
      braidProblem: braidIssue,
      basemapError: tiled ? basemap.error : null,
      // The fallback's labels are counted by its own layer; a stale braid count never shows.
      labelsHidden,
      labelsTooSmall,
    }),
    [
      basemapDone,
      routesDone,
      braidIssue,
      drawn,
      tiled,
      basemap.error,
      labelsHidden,
      labelsTooSmall,
    ],
  );
  useEffect(() => {
    latest.current.onStatus?.(status);
  }, [status]);

  // The arrow keys pan the map only while nothing is selected: with a selection they belong to
  // the editor, which nudges the selected stop, label or sticker.
  const keyboardPans = selection === null;
  const controller = useMemo(
    () =>
      interactive
        ? {
            dragRotate: true,
            touchRotate: true,
            keyboard: keyboardPans,
            // Off: with it, deck.gl holds every click back to see if a second one follows, and
            // selecting a stop or a line should be instant. Zoom with the wheel or the keys.
            doubleClickZoom: false,
            scrollZoom: { smooth: true, speed: 0.02 },
            inertia: false,
          }
        : false,
    [interactive, keyboardPans],
  );
  const dragging = drag !== null;
  const getCursor = useCallback(
    ({ isDragging, isHovering }: { isDragging: boolean; isHovering: boolean }) =>
      dragging || isDragging
        ? 'grabbing'
        : isHovering
          ? 'pointer'
          : interactive
            ? 'grab'
            : 'default',
    [dragging, interactive],
  );

  return (
    <div
      data-testid="poster-map"
      data-status={status.state}
      data-routes-drawn={status.routesDrawn}
      data-labels-hidden={status.labelsHidden}
      data-labels-too-small={status.labelsTooSmall || undefined}
      data-braid-problem={status.braidProblem ?? undefined}
      data-basemap-error={status.basemapError ?? undefined}
      style={{ position: 'absolute', inset: 0, overflow: 'hidden', background: mapBackground }}
    >
      {tiled ? (
        <div
          ref={basemapBox}
          aria-hidden="true"
          style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}
        />
      ) : null}
      {width > 0 && height > 0 ? (
        <DeckGL
          views={MAP_VIEW}
          viewState={{ ...deckView, maxPitch: 0 }}
          controller={controller}
          layers={layers}
          onViewStateChange={onViewStateChange}
          onInteractionStateChange={onInteractionStateChange}
          onError={onError}
          onClick={interactive ? onClick : null}
          onDragStart={interactive ? onDragStart : null}
          onDrag={interactive ? onDrag : null}
          onDragEnd={interactive ? onDragEnd : null}
          pickingRadius={interactive ? 4 : 0}
          getCursor={getCursor}
          width={width}
          height={height}
          style={{ position: 'absolute', left: '0', top: '0' }}
        />
      ) : null}
    </div>
  );
}
