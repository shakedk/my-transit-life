import Color from "color";

/** Your custom Mapbox style (the one the "Mapbox" tile layer used). */
export const CUSTOM_STYLE = "mapbox://styles/shakedk/clqbhnool00ab01pj57js18y6";

/**
 * Mapbox styles for the old Leaflet tile layers. Mapbox hosts no Stamen
 * Toner style, so the Toner layers use Mapbox's light style until a
 * Toner-like style exists in Mapbox Studio: change it here.
 */
export const STYLE_FOR_TILE_LAYER: Record<string, string> = {
  Mapbox: CUSTOM_STYLE,
  StamenToner: "mapbox://styles/mapbox/light-v11",
  StamenTonerLite: "mapbox://styles/mapbox/light-v11",
  StamenTonerLines: "mapbox://styles/mapbox/light-v11",
  StamenTonerBackground: "mapbox://styles/mapbox/light-v11",
  StamenTerrainLines: "mapbox://styles/mapbox/outdoors-v12",
  CartoDBLiteNoLabels: "mapbox://styles/mapbox/light-v11",
  AlidadeSmooth: "mapbox://styles/mapbox/light-v11",
};

/** A style with only a background color, for posters without a basemap. */
export function blankStyle(backgroundColor = "rgba(0,0,0,0)") {
  return {
    version: 8 as const,
    sources: {},
    layers: [
      {
        id: "background",
        type: "background" as const,
        paint: { "background-color": backgroundColor },
      },
    ],
  };
}

export function basemapStyle({
  tileLayerName,
  showGeoLayer = true,
  backgroundColor,
}: {
  tileLayerName?: string;
  showGeoLayer?: boolean;
  backgroundColor?: string;
}) {
  if (!showGeoLayer) return blankStyle(backgroundColor);
  return (tileLayerName && STYLE_FOR_TILE_LAYER[tileLayerName]) ?? CUSTOM_STYLE;
}

/**
 * Leaflet counts zoom in 256 px tiles, Mapbox GL and deck.gl in 512 px
 * tiles: the same scale is one level lower in Mapbox.
 */
export const leafletZoomToMapbox = (zoom: number) => zoom - 1;

/**
 * The zoom Leaflet's fitBounds picked: it rounds to 0.001, then floors to a
 * multiple of 0.1 (zoomSnap), in its own (256 px tile) units. Matching it
 * keeps stops and labels where the Leaflet posters had them.
 */
export function snapToLeafletZoom(mapboxZoom: number): number {
  const leaflet = mapboxZoom + 1;
  const rounded = Math.round(leaflet * 1000) / 1000;
  const floored = Math.floor(Math.round(rounded * 10 * 1000) / 1000) / 10;
  return Math.round((floored - 1) * 10) / 10;
}

/** A CSS color as deck.gl's [r, g, b, a] (0–255). */
export function toRgba(
  color: string | undefined,
  fallback: [number, number, number, number] = [0, 0, 0, 255],
): [number, number, number, number] {
  if (!color) return fallback;
  try {
    const c = Color(color);
    const [r, g, b] = c.rgb().array();
    return [
      Math.round(r ?? 0),
      Math.round(g ?? 0),
      Math.round(b ?? 0),
      Math.round(c.alpha() * 255),
    ];
  } catch {
    return fallback;
  }
}

/** The paint property that holds each layer type's opacity. */
const OPACITY_PROPERTIES: Record<string, string[]> = {
  background: ["background-opacity"],
  fill: ["fill-opacity"],
  line: ["line-opacity"],
  symbol: ["text-opacity", "icon-opacity"],
  raster: ["raster-opacity"],
  circle: ["circle-opacity", "circle-stroke-opacity"],
  "fill-extrusion": ["fill-extrusion-opacity"],
};

/** Opacity settings that fade every basemap layer to `opacity`. */
export function basemapOpacityPaint(
  layers: { id: string; type: string }[],
  opacity: number,
): { layerId: string; property: string; value: number }[] {
  return layers.flatMap((layer) =>
    (OPACITY_PROPERTIES[layer.type] ?? []).map((property) => ({
      layerId: layer.id,
      property,
      value: opacity,
    })),
  );
}
