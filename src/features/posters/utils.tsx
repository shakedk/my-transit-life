"use client";

import dynamic from "next/dynamic";
import { usePosterContext } from "./PosterContext";

const loading = () => <p>A map is loading</p>;

// Maps need the browser (Leaflet and WebGL), so they load on the client only.
const LeafletMap = dynamic(() => import("../../../components/map"), {
  loading,
  ssr: false,
});
const GlMap = dynamic(() => import("../map/PosterMapGL"), {
  loading,
  ssr: false,
});

/** The poster's map component: Leaflet, or the WebGL map with `?map=gl`. */
export const useMap = () =>
  usePosterContext().mapEngine === "gl" ? GlMap : LeafletMap;
