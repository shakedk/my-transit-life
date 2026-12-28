import { redirect } from "next/navigation";
import CreatePosterButton from "../../../components/CreatePosterButton";
import { loadEditorFiles } from "../../../src/server/posters/editorData";
import { findLegacyPosterId } from "../../../src/server/posters/repository";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

/**
 * Old links: `?posterType=&routeID=`. Opens the poster if one exists for
 * that layout and route, and otherwise offers to create one.
 */
export default async function LegacyPosterPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const posterType = first(params.posterType) ?? "";
  const routeID = first(params.routeID) ?? "";
  const { layout } = await loadEditorFiles(posterType, routeID);
  const id = await findLegacyPosterId(posterType, routeID);
  if (id) {
    const print = first(params.printMode) === "true" ? "?printMode=true" : "";
    redirect(`/posters/${id}${print}`);
  }
  return (
    <main>
      <h1>
        No poster yet for {routeID} ({layout})
      </h1>
      <CreatePosterButton layout={layout} routeId={routeID} />
    </main>
  );
}
