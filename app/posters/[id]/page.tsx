import type { Metadata } from "next";
import { notFound } from "next/navigation";
import PosterEditor from "../../../src/features/posters/PosterEditor";
import { loadEditorFiles } from "../../../src/server/posters/editorData";
import { getPoster } from "../../../src/server/posters/repository";
import { PosterIdSchema } from "../../../src/server/posters/schemas";

type Params = Promise<{ id: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

async function loadPoster(params: Params) {
  const id = PosterIdSchema.safeParse((await params).id);
  if (!id.success) notFound();
  const poster = await getPoster(id.data);
  if (!poster?.layout || !poster.routeId) notFound();
  return poster;
}

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  const id = PosterIdSchema.safeParse((await params).id);
  const poster = id.success ? await getPoster(id.data) : null;
  return { title: poster?.routeId ?? "Poster" };
}

export default async function PosterPage({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const poster = await loadPoster(params);
  const query = await searchParams;
  const files = await loadEditorFiles(
    poster.layout ?? "",
    poster.routeId ?? "",
  );
  return (
    <PosterEditor
      posterID={poster.id}
      {...files}
      isPrintMode={query.printMode === "true"}
      mapEngine={query.map === "gl" ? "gl" : "leaflet"}
    />
  );
}
