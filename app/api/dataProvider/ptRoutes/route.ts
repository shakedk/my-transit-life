import { NextResponse } from "next/server";
import { TransitDataAccess } from "../../../../src/lib/dataAPI/transitDataAccess";
import { HttpError, handle } from "../../../../src/server/http";

const transitDataAccess = new TransitDataAccess();

export function GET(request: Request) {
  return handle(async () => {
    const networkId = new URL(request.url).searchParams.get("networkId");
    if (!networkId) throw new HttpError(400, "networkId is required");
    return NextResponse.json(
      await transitDataAccess.getRoutesbyNetworkId(networkId),
    );
  });
}
