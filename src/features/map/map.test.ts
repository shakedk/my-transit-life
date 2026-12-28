import { describe, expect, it } from "vitest";
import {
  basemapOpacityPaint,
  basemapStyle,
  blankStyle,
  CUSTOM_STYLE,
  leafletZoomToMapbox,
  toRgba,
} from "./basemap";
import { boundsOf, buildRoutePaths } from "./routes";

describe("basemapStyle", () => {
  it("maps the old tile layers to Mapbox styles", () => {
    expect(basemapStyle({ tileLayerName: "Mapbox" })).toBe(CUSTOM_STYLE);
    expect(basemapStyle({ tileLayerName: "StamenToner" })).toMatch(
      /^mapbox:\/\//,
    );
    expect(basemapStyle({})).toBe(CUSTOM_STYLE);
  });

  it("uses a blank style with the background color when the basemap is off", () => {
    expect(
      basemapStyle({ showGeoLayer: false, backgroundColor: "#123456" }),
    ).toEqual(blankStyle("#123456"));
  });
});

describe("helpers", () => {
  it("converts Leaflet zoom to Mapbox zoom", () => {
    expect(leafletZoomToMapbox(13)).toBe(12);
  });

  it("converts CSS colors to RGBA, with a fallback", () => {
    expect(toRgba("#ff0000")).toEqual([255, 0, 0, 255]);
    expect(toRgba("rgba(0, 0, 255, 0.5)")).toEqual([0, 0, 255, 128]);
    expect(toRgba("snow")).toEqual([255, 250, 250, 255]);
    expect(toRgba("not a color", [1, 2, 3, 4])).toEqual([1, 2, 3, 4]);
    expect(toRgba(undefined)).toEqual([0, 0, 0, 255]);
  });

  it("fades every basemap layer type that has an opacity", () => {
    expect(
      basemapOpacityPaint(
        [
          { id: "bg", type: "background" },
          { id: "labels", type: "symbol" },
          { id: "sky", type: "sky" },
        ],
        0.2,
      ),
    ).toEqual([
      { layerId: "bg", property: "background-opacity", value: 0.2 },
      { layerId: "labels", property: "text-opacity", value: 0.2 },
      { layerId: "labels", property: "icon-opacity", value: 0.2 },
    ]);
  });
});

describe("buildRoutePaths", () => {
  const a: [number, number][] = [
    [0, 0],
    [1, 1],
  ];
  const b: [number, number][] = [
    [2, 2],
    [3, 3],
  ];

  it("draws a casing under each polyline segment, like the Leaflet map", () => {
    const { casings, lines } = buildRoutePaths({
      multiPolyLine: [a, b],
      pathColor: "#0000ff",
      pathWeight: 20,
    });
    expect(casings.map((c) => c.width)).toEqual([30, 30]);
    expect(lines.map((l) => [l.width, l.color])).toEqual([
      [20, [0, 0, 255, 255]],
      [20, [0, 0, 255, 255]],
    ]);
  });

  it("defaults to 10 px lines and casings", () => {
    const { casings, lines } = buildRoutePaths({ multiPolyLine: [a] });
    expect([casings[0]?.width, lines[0]?.width]).toEqual([10, 10]);
  });

  it("adds the overlay segment, thinner, in its own color", () => {
    const { lines } = buildRoutePaths({
      multiPolyLine: [a, b],
      pathWeight: 20,
      routeOverlayPatternNumber: 1,
      routeOverlayPatternColor: "#ff0000",
    });
    expect(lines.at(-1)).toMatchObject({
      path: b,
      width: 14,
      color: [255, 0, 0, 255],
    });
  });

  it("uses the patterns when there are any", () => {
    const { lines } = buildRoutePaths({
      multiPolyLine: [a],
      patterns: [
        { properties: { route_id: "r1" }, geometry: { coordinates: b } },
      ],
    });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ id: "r1", path: b });
  });

  it("finds the bounds of all paths", () => {
    expect(boundsOf([a, b])).toEqual([
      [0, 0],
      [3, 3],
    ]);
  });
});
