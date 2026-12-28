import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { findPosterLayout } from "../../../src/features/posters/layouts/names";
import PosterEditor from "../../../src/features/posters/PosterEditor";
import {
  loadDesignConfig,
  loadRouteData,
} from "../../../src/server/posters/loadPosterData";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

export async function generateMetadata({
  searchParams,
}: {
  searchParams: SearchParams;
}): Promise<Metadata> {
  return { title: first((await searchParams).routeID) ?? "Poster" };
}

export default async function PosterPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const routeID = first(params.routeID) ?? "";
  const layout = findPosterLayout(first(params.posterType) ?? "");
  if (!layout) notFound();

  const [routeData, routeDesignConfig] = await Promise.all([
    loadRouteData(routeID),
    loadDesignConfig(layout, routeID),
  ]);
  if (!routeData || !routeDesignConfig) notFound();

  return (
    <PosterEditor
      layout={layout}
      routeID={routeID}
      routeData={routeData}
      routeDesignConfig={routeDesignConfig}
      isPrintMode={first(params.printMode) === "true"}
    />
  );
}
