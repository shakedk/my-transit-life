"use client";

import { WebMercatorViewport } from "@deck.gl/core";
import { ScatterplotLayer } from "@deck.gl/layers";
import { MapboxOverlay } from "@deck.gl/mapbox";
import "mapbox-gl/dist/mapbox-gl.css";
import { useEffect, useMemo, useState } from "react";
import { Map as MapboxMap, useControl } from "react-map-gl/mapbox";
import { BraidLayer } from "transit-braid-deck";
import { publicEnv } from "../../config/env";

interface Pattern {
  geometry: { coordinates: [number, number][] };
  properties: { route_id: string; route_color?: string };
}
interface Stop {
  stop_id: string;
  stop_lat: number;
  stop_lon: number;
}

const COLORS = ["#e4002b", "#0072ce", "#00a650", "#ff8200"];

/**
 * Lab: one route at the A0 poster's size (4960 × 7016 CSS px), drawn with
 * deck.gl and transit-braid over a Mapbox GL basemap. deck.gl draws at
 * `pixelRatio` device pixels per CSS pixel; Mapbox GL follows the page's
 * devicePixelRatio (set it to the same value). Used to measure print quality (round 6a).
 */
export default function PrintTestMap({
  patterns,
  stops,
  width,
  height,
  pixelRatio,
}: {
  patterns: Pattern[];
  stops: Stop[];
  width: number;
  height: number;
  pixelRatio: number;
}) {
  const [ready, setReady] = useState({ map: false });

  const routes = useMemo(
    () => ({
      type: "FeatureCollection" as const,
      features: patterns.map((p, i) => ({
        type: "Feature" as const,
        id: p.properties.route_id,
        properties: { color: COLORS[i % COLORS.length] },
        geometry: {
          type: "LineString" as const,
          coordinates: p.geometry.coordinates,
        },
      })),
    }),
    [patterns],
  );

  const viewState = useMemo(() => {
    const coords = patterns.flatMap((p) => p.geometry.coordinates);
    const lngs = coords.map((c) => c[0]);
    const lats = coords.map((c) => c[1]);
    const viewport = new WebMercatorViewport({ width, height }).fitBounds(
      [
        [Math.min(...lngs), Math.min(...lats)],
        [Math.max(...lngs), Math.max(...lats)],
      ],
      { padding: 400 },
    );
    return {
      longitude: viewport.longitude,
      latitude: viewport.latitude,
      zoom: viewport.zoom,
    };
  }, [patterns, width, height]);

  const layers = [
    new BraidLayer({ id: "routes", data: routes, lineWidth: 24, spacing: 6 }),
    new ScatterplotLayer<Stop>({
      id: "stops",
      data: stops,
      getPosition: (s) => [s.stop_lon, s.stop_lat],
      getRadius: 18,
      radiusUnits: "pixels",
      getFillColor: [255, 255, 255],
      getLineColor: [0, 0, 0],
      getLineWidth: 6,
      lineWidthUnits: "pixels",
      stroked: true,
    }),
  ];

  return (
    <div
      id="print-test"
      data-ready={ready.map ? "true" : "false"}
      style={{ position: "relative", width, height }}
    >
      <MapboxMap
        mapboxAccessToken={publicEnv.mapboxToken}
        mapStyle="mapbox://styles/shakedk/clqbhnool00ab01pj57js18y6"
        initialViewState={viewState}
        style={{ width, height }}
        interactive={false}
        preserveDrawingBuffer
        onIdle={() => setReady((r) => (r.map ? r : { ...r, map: true }))}
      >
        <DeckOverlay layers={layers} />
      </MapboxMap>
    </div>
  );
}

/**
 * deck.gl drawn inside Mapbox GL's own WebGL context (interleaved), so the
 * page has one A0 canvas instead of two. Two canvases at 300 dpi don't fit
 * in Chrome's GPU memory budget, and Chrome halves the second one.
 */
function DeckOverlay({ layers }: { layers: unknown[] }) {
  const overlay = useControl(
    () => new MapboxOverlay({ interleaved: true, layers: [] }),
  );
  useEffect(() => {
    overlay.setProps({ layers: layers as never });
  }, [overlay, layers]);
  return null;
}
