import { NextResponse } from "next/server";
import { handle, readJson } from "../../../src/server/http";
import { findOrCreatePoster } from "../../../src/server/posters/repository";
import { CreatePosterSchema } from "../../../src/server/posters/schemas";

/** Finds or creates the poster for a layout and route. Returns its ID. */
export function POST(request: Request) {
  return handle(async () => {
    const input = await readJson(request, CreatePosterSchema);
    const { id, created } = await findOrCreatePoster(input);
    return NextResponse.json({ id }, { status: created ? 201 : 200 });
  });
}
