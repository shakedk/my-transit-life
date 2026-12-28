import { notFound } from "next/navigation";
import PrintTestLoader from "../../../src/features/lab/PrintTestLoader";
import { loadRouteData } from "../../../src/server/posters/loadPosterData";

export const metadata = { title: "Print test (lab)" };

type SearchParams = Promise<Record<string, string | undefined>>;

/** Lab only: not linked from the app. See src/features/lab/PrintTestMap.tsx. */
export default async function PrintTestPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  if (process.env.NODE_ENV === "production" && process.env.LAB_PAGES !== "1") {
    notFound();
  }
  const params = await searchParams;
  const routeData = await loadRouteData(params.routeId ?? "tlv25");
  if (!routeData?.patterns) notFound();
  return (
    <PrintTestLoader
      patterns={routeData.patterns}
      stops={routeData.stops ?? []}
      width={4960}
      height={7016}
      pixelRatio={Number(params.pixelRatio ?? 2)}
    />
  );
}
