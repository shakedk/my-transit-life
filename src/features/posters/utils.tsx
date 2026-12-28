import axios from "axios";
import dashify from "dashify";
import dynamic from "next/dynamic";
import React from "react";
/** The DB key of a poster: its layout and route, dashed. */
export const posterSlug = (posterType: string, routeID: string) =>
  `${dashify(posterType)}-${dashify(routeID)}`;

export const createPosterInDB = async (posterType, routeID) => {
  try {
    await axios.post("/api/poster/", {
      posterType,
      routeID,
      slug: posterSlug(posterType, routeID),
    });
  } catch (e) {
    console.log("Can't create/verify the poster-routeID exists in DB", e);
  }
};

export const getPosterIDInDB = async (posterType, routeID) => {
  const slug = posterSlug(posterType, routeID);
  try {
    const res = await axios.get("/api/poster/getBySlug", { params: { slug } });
    return res.data.posterID;
  } catch (e) {
    console.log(`Can't find poster-routeID ${slug} in DB`, e);
  }
};

export const useMap = () => {
  const map = React.useMemo(
    () =>
      dynamic(() => import("../../../components/map"), {
        loading: () => <p>A map is loading</p>,
        ssr: false, // This line is important. It's what prevents server-side render
      }),
    [
      /* list variables which should trigger a re-render here */
    ],
  );
  return map;
};
