"use client";

import Color from "color";
import { useEffect, useMemo, useState } from "react";
import { Marker, type MarkerDragEvent } from "react-map-gl/mapbox";
import { Textarea } from "theme-ui";
import type { StopEdit } from "../posters/model";
import { displayedStopIds, stopPosition } from "./stops";
import type { PosterMapProps, RouteStop } from "./types";

type SaveStop = (stopId: string, edit: StopEdit) => void;

/**
 * Stop dots, stop labels and (in edit mode) the stop list, as HTML over the
 * map, so they stay vector in a PDF. Positions match the Leaflet map.
 */
export default function StopLayers({
  props,
  saveStop,
}: {
  props: PosterMapProps;
  saveStop: SaveStop;
}) {
  const {
    stops,
    stopDataFromDB = {},
    stopIDsToDisplayFromConfig,
    showMarkers,
    showStopLabels,
    isInEditMode = false,
    isPrintMode,
  } = props;

  const initial = useMemo(
    () => displayedStopIds(stops, stopDataFromDB, stopIDsToDisplayFromConfig),
    [stops, stopDataFromDB, stopIDsToDisplayFromConfig],
  );
  const [shown, setShown] = useState(initial);
  useEffect(() => setShown(initial), [initial]);

  const toggle = (stopId: string, toDisplay: boolean) => {
    setShown((current) => {
      const next = new Set(current);
      if (toDisplay) next.add(stopId);
      else next.delete(stopId);
      return next;
    });
    saveStop(stopId, { toDisplay });
  };

  const visible = stops.filter((stop) => shown.has(stop.stop_id));
  return (
    <>
      {showMarkers &&
        visible
          .filter((stop) => stop.stop_id !== "OPTIBUS_background")
          .map((stop) => (
            <StopDot
              key={stop.stop_id}
              stop={stop}
              props={props}
              draggable={isInEditMode}
              saveStop={saveStop}
            />
          ))}
      {showStopLabels &&
        visible.map((stop) => (
          <StopLabel
            key={stop.stop_id}
            stop={stop}
            props={props}
            editable={isInEditMode}
            saveStop={saveStop}
          />
        ))}
      {!isPrintMode && isInEditMode && (
        <StopList stops={stops} shown={shown} onToggle={toggle} />
      )}
    </>
  );
}

/** The dot's SVG, in the three styles the designs use (67 × 67 viewBox). */
function dotSvg({
  isSingleDot,
  isSimpleDot,
  stopColor,
  stopBackgroundColor,
}: PosterMapProps) {
  if (isSingleDot) {
    return (
      <>
        <circle
          cx="34"
          cy="34"
          r="1"
          stroke={stopBackgroundColor}
          strokeWidth="1.5"
          fill="none"
        />
        <circle cx="34" cy="34" r="1" fill={stopColor} />
      </>
    );
  }
  if (isSimpleDot) return <circle cx="34" cy="34" r="0.5" fill={stopColor} />;
  return (
    <>
      <circle
        cx="34"
        cy="34"
        r="3.2"
        stroke="snow"
        strokeWidth="1.5"
        fill="none"
      />
      <circle
        cx="34"
        cy="34"
        r="3"
        stroke={stopColor}
        strokeWidth="1.5"
        fill="none"
      />
      <circle cx="34" cy="34" r="1" fill={stopColor} />
    </>
  );
}

function StopDot({
  stop,
  props,
  draggable,
  saveStop,
}: {
  stop: RouteStop;
  props: PosterMapProps;
  draggable: boolean;
  saveStop: SaveStop;
}) {
  const position = stopPosition(
    stop,
    props.stopDataFromDB?.[stop.stop_id],
    "marker",
  );
  if (!position) return null;
  // Leaflet anchored the icon at (size/2 + 17), so the dot sits 17 px
  // up-left. Without a size it had no anchor: the 67 px icon's corner was on
  // the stop.
  const size = props.stopCircleSize ?? 67;
  const shift = props.stopCircleSize ? -(size / 2 + 17) : 0;
  return (
    <Marker
      longitude={position[0]}
      latitude={position[1]}
      anchor="top-left"
      draggable={draggable}
      onDragEnd={(event: MarkerDragEvent) =>
        saveStop(stop.stop_id, {
          marker_lat: event.lngLat.lat,
          marker_lon: event.lngLat.lng,
        })
      }
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 67 67"
        width={size}
        height={size}
        style={{ position: "absolute", left: shift, top: shift }}
      >
        {dotSvg(props)}
      </svg>
    </Marker>
  );
}

function StopLabel({
  stop,
  props,
  editable,
  saveStop,
}: {
  stop: RouteStop;
  props: PosterMapProps;
  editable: boolean;
  saveStop: SaveStop;
}) {
  const saved = props.stopDataFromDB?.[stop.stop_id];
  const savedPosition = stopPosition(stop, saved, "label");
  const savedText =
    (saved?.stopModifiedName as string | undefined) || stop.stop_name;
  const savedWidth = saved?.labelWidth as number | undefined;
  const savedHeight = saved?.labelHeight as number | undefined;

  const [label, setLabel] = useState({
    text: savedText,
    width: savedWidth,
    height: savedHeight,
    position: savedPosition,
  });
  useEffect(() => {
    setLabel({
      text: savedText,
      width: savedWidth,
      height: savedHeight,
      position: savedPosition,
    });
    // savedPosition is a new array each render; compare its numbers.
  }, [
    savedText,
    savedWidth,
    savedHeight,
    savedPosition?.[0],
    savedPosition?.[1],
  ]);

  if (!label.position) return null;
  const save = (next: typeof label) =>
    saveStop(stop.stop_id, {
      stopOriginalName: stop.stop_name,
      stopModifiedName: next.text,
      label_lon: next.position?.[0],
      label_lat: next.position?.[1],
      labelWidth: next.width,
      labelHeight: next.height,
    });

  const isLogo = stop.stop_name === "OPTIBUS";
  const iconSize = isLogo ? 500 : 300;
  const iconSrc = isLogo
    ? "/logos/optibus.svg"
    : editable
      ? "/point.svg"
      : "/transparentPoint.svg";
  const background = props.stopBackgroundColor
    ? Color(props.stopBackgroundColor).alpha(0.85).string()
    : undefined;

  return (
    <Marker
      longitude={label.position[0]}
      latitude={label.position[1]}
      anchor="top-left"
      draggable={editable}
      onDragEnd={(event: MarkerDragEvent) => {
        const next = {
          ...label,
          position: [event.lngLat.lng, event.lngLat.lat] as [number, number],
        };
        setLabel(next);
        save(next);
      }}
    >
      {/* The drag handle, centered on the point, as in the Leaflet map. */}
      {/* biome-ignore lint/performance/noImgElement: a fixed-size SVG over a WebGL map */}
      <img
        src={iconSrc}
        alt=""
        width={iconSize}
        height={iconSize}
        style={{
          position: "absolute",
          left: -iconSize / 2,
          top: -iconSize / 2,
          pointerEvents: editable ? "auto" : "none",
        }}
      />
      {!isLogo && (
        <Textarea
          value={label.text}
          disabled={!editable}
          // Typing or resizing must not start a drag of the marker.
          onMouseDown={(event) => event.stopPropagation()}
          onChange={(event) => {
            const next = { ...label, text: event.target.value };
            setLabel(next);
            save(next);
          }}
          onMouseUp={(event) => {
            if (!editable) return;
            const area = event.target as HTMLTextAreaElement;
            const next = {
              ...label,
              width: area.offsetWidth || label.width,
              height: area.offsetHeight || label.height,
            };
            setLabel(next);
            save(next);
          }}
          sx={{
            resize: editable ? "both" : "none",
            position: "absolute",
            // Leaflet put the label 4 px right and below the point. Strings:
            // theme-ui reads a number here as a step of its spacing scale.
            top: "4px",
            left: "4px",
            padding: 0,
            width: label.width || "min-content",
            height: label.height || "min-content",
            fontSize: props.stopFontSize || 40,
            fontWeight: "bold",
            fontFamily: props.stopFont || props.font || "Helvetica",
            color: props.stopFontColor || "#FFFFFF",
            backgroundColor: background,
            zIndex: 500,
            border: "none",
            textAlign: "center",
            borderRadius: 50,
          }}
        />
      )}
    </Marker>
  );
}

/** Edit mode: a checkbox per stop, to show or hide it on the poster. */
function StopList({
  stops,
  shown,
  onToggle,
}: {
  stops: RouteStop[];
  shown: Set<string>;
  onToggle: (stopId: string, toDisplay: boolean) => void;
}) {
  const sorted = [...stops].sort((a, b) =>
    `${a.stop_name} (${a.stop_id})`.localeCompare(
      `${b.stop_name} (${b.stop_id})`,
    ),
  );
  return (
    <fieldset
      style={{
        position: "absolute",
        top: 10,
        right: 10,
        zIndex: 10,
        maxHeight: "60%",
        overflowY: "auto",
        background: "white",
        padding: 8,
        fontSize: 14,
        border: "1px solid #ccc",
      }}
    >
      <legend>Stops</legend>
      {sorted.map((stop) => (
        <label key={stop.stop_id} style={{ display: "block" }}>
          <input
            type="checkbox"
            checked={shown.has(stop.stop_id)}
            onChange={(event) => onToggle(stop.stop_id, event.target.checked)}
          />{" "}
          {stop.stop_name} ({stop.stop_id})
        </label>
      ))}
    </fieldset>
  );
}
