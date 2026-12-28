import { NextResponse } from "next/server";
import { TransitDataAccess } from "../../../../src/lib/dataAPI/transitDataAccess";
import { handle } from "../../../../src/server/http";

const transitDataAccess = new TransitDataAccess();

export function GET() {
  return handle(async () =>
    NextResponse.json(await transitDataAccess.getAvailableNetworks()),
  );
}
