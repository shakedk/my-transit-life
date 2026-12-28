"use client";

import type { Layer } from "@deck.gl/core";
import { PathLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";
import { useMemo } from "react";
import {
  Map as MapboxMap,
  type MapEvent,
  useControl,
} from "react-map-gl/mapbox";
import { publicEnv } from "../../config/env";
import {
  basemapOpacityPaint,
  basemapStyle,
  leafletZoomToMapbox,
} from "./basemap";
import { boundsOf, buildRoutePaths, type RoutePath } from "./routes";
import type { PosterMapProps } from "./types";

/**
 * The poster map on Mapbox GL, with deck.gl drawn inside Mapbox's own WebGL
 * context (interleaved). One canvas prints A0 at 300 dpi; two canvases
 * don't fit Chrome's GPU memory budget (see docs/print-test).
 */
export default function PosterMapGL(props: PosterMapProps) {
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

  const { casings, lines } = useMemo(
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

  const initialViewState = useMemo(
    () => ({
      bounds: boundsOf(lines.map((line) => line.path)),
      fitBoundsOptions: {
        padding: 0,
        maxZoom: mapZoom ? leafletZoomToMapbox(mapZoom) : undefined,
      },
    }),
    [lines, mapZoom],
  );

  const layers = useMemo(
    () => [
      routeLayer("route-casings", casings),
      routeLayer("route-lines", lines),
    ],
    [casings, lines],
  );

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
      onLoad={fadeBasemap}
    >
      <DeckOverlay layers={layers} />
    </MapboxMap>
  );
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
