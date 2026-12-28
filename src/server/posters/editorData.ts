import "server-only";
import { notFound } from "next/navigation";
import { findPosterLayout } from "../../features/posters/layouts/names";
import { loadDesignConfig, loadRouteData } from "./loadPosterData";

/** The files the editor needs for a layout and route. 404s if any is missing. */
export async function loadEditorFiles(layoutName: string, routeId: string) {
  const layout = findPosterLayout(layoutName);
  if (!layout) notFound();
  const [routeData, routeDesignConfig] = await Promise.all([
    loadRouteData(routeId),
    loadDesignConfig(layout, routeId),
  ]);
  if (!routeData || !routeDesignConfig) notFound();
  return { layout, routeData, routeDesignConfig };
}
