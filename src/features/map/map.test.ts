import { describe, expect, it } from "vitest";
import {
  basemapOpacityPaint,
  basemapStyle,
  blankStyle,
  CUSTOM_STYLE,
  leafletZoomToMapbox,
  snapToLeafletZoom,
  toRgba,
} from "./basemap";
import {
  boundsOf,
  braidedPaths,
  buildRoutePaths,
  laneSpacing,
  patternsToRoutes,
} from "./routes";
import { displayedStopIds, stopPosition } from "./stops";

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
  it("snaps a fitted zoom down to Leaflet's 0.1 steps", () => {
    expect(snapToLeafletZoom(11.379)).toBe(11.3);
    expect(snapToLeafletZoom(11.4)).toBe(11.4);
    expect(snapToLeafletZoom(11.3999)).toBe(11.4);
    expect(snapToLeafletZoom(11.3989)).toBe(11.3);
  });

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

describe("braiding helpers", () => {
  const p = (id: string, coordinates: [number, number][]) => ({
    properties: { route_id: id },
    geometry: { coordinates },
  });
  const patterns = [
    p("a", [
      [0, 0],
      [1, 1],
    ]),
    p("b", [
      [0, 0],
      [2, 2],
    ]),
  ];

  it("draws all patterns when nothing was selected", () => {
    expect(patternsToRoutes(patterns).features.map((f) => f.id)).toEqual([
      "a",
      "b",
    ]);
  });

  it("draws only the patterns marked shown when a selection exists", () => {
    const routes = patternsToRoutes(patterns, {
      a: { toDisplay: false },
      b: { toDisplay: true },
    });
    expect(routes.features.map((f) => f.id)).toEqual(["b"]);
  });

  it("gives every lane a casing and a line in the path color", () => {
    const { casings, lines } = braidedPaths(
      [
        {
          id: "a",
          geometry: {
            coordinates: [
              [0, 0],
              [1, 1],
            ],
          },
        },
      ],
      { pathColor: "#00ff00", pathWeight: 12 },
    );
    expect(casings[0]).toMatchObject({ id: "a-casing", width: 22 });
    expect(lines[0]).toMatchObject({
      id: "a",
      width: 12,
      color: [0, 255, 0, 255],
    });
  });

  it("leaves room between lanes for the casing", () => {
    expect([laneSpacing(4), laneSpacing(20)]).toEqual([2, 5]);
  });
});

describe("stops", () => {
  const stop = (id: string) => ({
    stop_id: id,
    stop_name: id,
    stop_lat: 1,
    stop_lon: 2,
  });
  const stops = [stop("a"), stop("b"), stop("c")];

  it("shows the stops saved as shown when the design lists none", () => {
    const shown = displayedStopIds(stops, {
      a: { toDisplay: true },
      b: { toDisplay: false },
    });
    expect([...shown]).toEqual(["a"]);
  });

  it("shows nothing for a new poster without a stop list (like Leaflet)", () => {
    expect(displayedStopIds(stops, {}).size).toBe(0);
  });

  it("shows the design's stops unless the poster hid them", () => {
    const shown = displayedStopIds(stops, { b: { toDisplay: false } }, [
      "a",
      "b",
      "zz",
    ]);
    expect([...shown]).toEqual(["a"]);
  });

  it("limits saved stops to the design's list", () => {
    const shown = displayedStopIds(stops, { c: { toDisplay: true } }, ["a"]);
    expect([...shown].sort()).toEqual(["a"]);
  });

  it("uses a saved position, else the stop's own, and refuses bad numbers", () => {
    expect(
      stopPosition(stop("a"), { label_lat: 5, label_lon: 6 }, "label"),
    ).toEqual([6, 5]);
    expect(stopPosition(stop("a"), undefined, "marker")).toEqual([2, 1]);
    expect(
      stopPosition({ ...stop("a"), stop_lat: Number.NaN }, undefined, "marker"),
    ).toBeNull();
  });
});
