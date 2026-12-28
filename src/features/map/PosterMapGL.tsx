"use client";

import type { Layer } from "@deck.gl/core";
import { PathLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useMemo, useState } from "react";
import {
  Map as MapboxMap,
  type MapEvent,
  useControl,
} from "react-map-gl/mapbox";
import { publicEnv } from "../../config/env";
import { useSavePoster } from "../posters/api";
import type { StopEdit } from "../posters/model";
import {
  basemapOpacityPaint,
  basemapStyle,
  leafletZoomToMapbox,
  snapToLeafletZoom,
} from "./basemap";
import {
  boundsOf,
  braidedPaths,
  buildRoutePaths,
  laneSpacing,
  patternsToRoutes,
  type RoutePath,
} from "./routes";
import StopLayers from "./StopLayers";
import type { PosterMapProps } from "./types";

/**
 * The poster map on Mapbox GL, with deck.gl drawn inside Mapbox's own WebGL
 * context (interleaved). One canvas prints A0 at 300 dpi; two canvases
 * don't fit Chrome's GPU memory budget (see docs/print-test).
 */
export default function PosterMapGL(props: PosterMapProps) {
  const savePoster = useSavePoster(props.posterID);
  const saveStop = (stopId: string, edit: StopEdit) =>
    savePoster.mutate({ stops: { [stopId]: edit } });
  /** The map's zoom after it fits the route; braiding needs the scale. */
  const [zoom, setZoom] = useState<number>();
  const {
    multiPolyLine,
    patterns,
    backgroundColor,
    mapOpacity,
    tileLayerName,
    showGeoLayer,
    pathColor,
    pathWeight,
    mapZoom,
    routeOverlayPatternNumber,
    routeOverlayPatternColor,
  } = props;

  const plain = useMemo(
    () =>
      buildRoutePaths({
        multiPolyLine,
        patterns,
        pathColor,
        pathWeight,
        routeOverlayPatternNumber,
        routeOverlayPatternColor,
      }),
    [
      multiPolyLine,
      patterns,
      pathColor,
      pathWeight,
      routeOverlayPatternNumber,
      routeOverlayPatternColor,
    ],
  );

  const braided = useBraidedPatterns({
    patterns,
    // Like the Leaflet map, draw every pattern: saved selections date from a
    // save bug and would hide routes that posters showed until now.
    selection: undefined,
    pathColor,
    pathWeight,
    zoom,
  });
  // Plain lines until the braid is ready (or when there is nothing to braid).
  const { casings, lines } = braided ?? plain;

  const initialViewState = useMemo(
    () => ({
      bounds: boundsOf(plain.lines.map((line) => line.path)),
      fitBoundsOptions: {
        padding: 0,
        maxZoom: mapZoom ? leafletZoomToMapbox(mapZoom) : undefined,
      },
    }),
    [plain, mapZoom],
  );

  const layers = useMemo(
    () => [
      routeLayer("route-casings", casings),
      routeLayer("route-lines", lines),
    ],
    [casings, lines],
  );

  const onLoad = (event: MapEvent) => {
    const map = event.target;
    // Leaflet snapped the fitted zoom down to 0.1 steps; do the same.
    map.jumpTo({ zoom: snapToLeafletZoom(map.getZoom()) });
    setZoom(map.getZoom());
    fadeBasemap(event);
  };

  const fadeBasemap = (event: MapEvent) => {
    if (mapOpacity === undefined || mapOpacity >= 1) return;
    const map = event.target;
    for (const { layerId, property, value } of basemapOpacityPaint(
      map.getStyle()?.layers ?? [],
      mapOpacity,
    )) {
      // The property name depends on the layer type, which TS can't follow.
      (
        map as unknown as {
          setPaintProperty(id: string, name: string, value: number): void;
        }
      ).setPaintProperty(layerId, property, value);
    }
  };

  return (
    <MapboxMap
      mapboxAccessToken={publicEnv.mapboxToken}
      mapStyle={basemapStyle({ tileLayerName, showGeoLayer, backgroundColor })}
      initialViewState={initialViewState}
      style={{
        width: "100%",
        height: "100%",
        background: backgroundColor || "transparent",
      }}
      interactive={false}
      preserveDrawingBuffer
      onLoad={onLoad}
    >
      <DeckOverlay layers={layers} />
      <StopLayers props={props} saveStop={saveStop} />
    </MapboxMap>
  );
}

/**
 * Routes that share a street, drawn side by side (transit-braid), each with
 * its own white casing. Null until the result is ready, or when there are
 * fewer than two patterns to braid.
 */
function useBraidedPatterns({
  patterns,
  selection,
  pathColor,
  pathWeight,
  zoom,
}: {
  patterns?: PosterMapProps["patterns"];
  selection?: PosterMapProps["displsyedPatternsFromDB"];
  pathColor?: string;
  pathWeight?: number;
  zoom?: number;
}) {
  const [result, setResult] = useState<{
    casings: RoutePath[];
    lines: RoutePath[];
  } | null>(null);
  useEffect(() => {
    if (!patterns || zoom === undefined) return;
    const routes = patternsToRoutes(patterns, selection);
    if (routes.features.length < 2) {
      setResult(null);
      return;
    }
    let cancelled = false;
    const width = pathWeight || 10;
    import("transit-braid")
      .then(({ sideBySide }) =>
        sideBySide(routes, {
          zoom,
          lineWidth: width,
          spacing: laneSpacing(width),
        }),
      )
      .then(({ lines }) => {
        if (!cancelled) {
          setResult(braidedPaths(lines.features, { pathColor, pathWeight }));
        }
      })
      .catch((error: unknown) => {
        // Keep the plain lines; braiding is a nicety.
        console.error("Braiding the routes failed", error);
      });
    return () => {
      cancelled = true;
    };
  }, [patterns, selection, pathColor, pathWeight, zoom]);
  return result;
}

function routeLayer(id: string, data: RoutePath[]) {
  return new PathLayer<RoutePath>({
    id,
    data,
    getPath: (d) => d.path,
    getColor: (d) => d.color,
    getWidth: (d) => d.width,
    widthUnits: "pixels",
    jointRounded: true,
    capRounded: true,
  });
}

/** deck.gl layers, drawn inside the Mapbox map's WebGL context. */
function DeckOverlay({ layers }: { layers: Layer[] }) {
  const overlay = useControl(
    () =>
      new MapboxOverlay({
        interleaved: true,
        layers: [],
        // React's double mount in development attaches twice to the same
        // WebGL context, in parallel; the second attach reuses the device.
        deviceProps: { _reuseDevices: true },
      }),
  );
  overlay.setProps({ layers });
  return null;
}
