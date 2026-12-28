import { NextResponse } from "next/server";
import { requireUser } from "../../../../src/server/auth/session";
import {
  assertSameOrigin,
  HttpError,
  handle,
  readJson,
} from "../../../../src/server/http";
import {
  deletePoster,
  getPoster,
  updatePoster,
} from "../../../../src/server/posters/repository";
import {
  PosterIdSchema,
  PosterPatchSchema,
} from "../../../../src/server/posters/schemas";

type Context = { params: Promise<{ id: string }> };

async function posterId(context: Context) {
  const parsed = PosterIdSchema.safeParse((await context.params).id);
  if (!parsed.success) throw new HttpError(404, "poster not found");
  return parsed.data;
}

const notFound = () => new HttpError(404, "poster not found");

export function GET(_request: Request, context: Context) {
  return handle(async () => {
    const poster = await getPoster(await posterId(context));
    if (!poster) throw notFound();
    return NextResponse.json(poster);
  });
}

export function PUT(request: Request, context: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    await requireUser();
    const id = await posterId(context);
    const patch = await readJson(request, PosterPatchSchema);
    if (!(await updatePoster(id, patch))) throw notFound();
    return new Response(null, { status: 204 });
  });
}

export function DELETE(request: Request, context: Context) {
  return handle(async () => {
    assertSameOrigin(request);
    await requireUser();
    if (!(await deletePoster(await posterId(context)))) throw notFound();
    return new Response(null, { status: 204 });
  });
}
