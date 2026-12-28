import { NextResponse } from "next/server";
import { requireUser } from "../../../src/server/auth/session";
import {
  assertSameOrigin,
  HttpError,
  handle,
  readJson,
} from "../../../src/server/http";
import {
  loadDesignConfig,
  loadRouteData,
} from "../../../src/server/posters/loadPosterData";
import { createPoster } from "../../../src/server/posters/repository";
import { CreatePosterSchema } from "../../../src/server/posters/schemas";

/** Creates a new poster, owned by the signed-in user. Returns its ID. */
export function POST(request: Request) {
  return handle(async () => {
    assertSameOrigin(request);
    const user = await requireUser();
    const input = await readJson(request, CreatePosterSchema);
    const [routeData, designConfig] = await Promise.all([
      loadRouteData(input.routeId),
      loadDesignConfig(input.layout, input.routeId),
    ]);
    if (!routeData || !designConfig) {
      throw new HttpError(400, "this route has no design for this layout");
    }
    const id = await createPoster(input, user.uid);
    return NextResponse.json({ id }, { status: 201 });
  });
}
