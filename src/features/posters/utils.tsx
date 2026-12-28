import dashify from "dashify";
import dynamic from "next/dynamic";
import React from "react";
/** The DB key of a poster: its layout and route, dashed. */
export const posterSlug = (posterType: string, routeID: string) =>
  `${dashify(posterType)}-${dashify(routeID)}`;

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
