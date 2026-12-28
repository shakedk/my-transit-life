import type { Metadata } from "next";
import Link from "next/link";
import { listRouteIDs } from "../../src/server/posters/loadPosterData";
import styles from "./routeSelector.module.css";

export const metadata: Metadata = { title: "RouteSelector" };

const ROUTE_NAMES: Record<string, string> = {
  nyc2: "NYC - 2 Train",
  nycF: "NYC - F Train",
  nycN: "NYC - N Train",
  tflVictoria: "London Victoria Line",
  tflCircle: "London Circle Line",
  tflNorthern: "London Northern Line",
};

const SECTIONS = [
  { title: "Geo WITH Logo", layout: "posterGeoLogo" },
  { title: "Geo WITH Logo Horizontal", layout: "posterGeoLogoHorizontal" },
  { title: "Geo WITHOUT Logo", layout: "posterGeoNoLogo" },
  { title: "Full Poster + Logo", layout: "posterFullMapLogo" },
  { title: "Big border (no logo)", layout: "posterBigFrameNoLogo" },
];

export default async function RouteSelectorPage() {
  const routeIDs = await listRouteIDs();
  return (
    <>
      {SECTIONS.map(({ title, layout }) => (
        <section key={layout}>
          <h1>{title}</h1>
          <div className={styles.container}>
            {routeIDs.map((routeID) => (
              <Link
                key={routeID}
                href={`/posters/poster?posterType=${layout}&routeID=${routeID}`}
                target="_blank"
              >
                <button type="button" className={styles.button}>
                  {ROUTE_NAMES[routeID] ?? routeID}
                </button>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
