import { NextResponse } from "next/server";
import { requireUser } from "../../../src/server/auth/session";
import { assertSameOrigin, handle, readJson } from "../../../src/server/http";
import {
  createPoster,
  findPosterId,
} from "../../../src/server/posters/repository";
import { CreatePosterSchema } from "../../../src/server/posters/schemas";

/**
 * Finds the poster for a layout and route and returns its ID. Creates it if
 * it doesn't exist, which needs a signed-in user.
 */
export function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const input = await readJson(request, CreatePosterSchema);
    const existing = await findPosterId(input);
    if (existing) return NextResponse.json({ id: existing });
    const user = await requireUser();
    const id = await createPoster(input, user.uid);
    return NextResponse.json({ id }, { status: 201 });
  });
}
