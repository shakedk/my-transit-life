import dashify from "dashify";

/** The DB key of a poster: its layout and route, dashed. */
export const posterSlug = (posterType: string, routeID: string) =>
  `${dashify(posterType)}-${dashify(routeID)}`;
