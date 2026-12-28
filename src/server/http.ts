import "server-only";
import { NextResponse } from "next/server";
import { ZodError, type ZodType } from "zod";

/** Requests larger than this are refused (posters are a few KB). */
const MAX_BODY_BYTES = 256 * 1024;

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const jsonError = (status: number, message: string) =>
  NextResponse.json({ error: message }, { status });

/** Reads and validates a JSON body. Throws HttpError 400/413. */
export async function readJson<T>(
  request: Request,
  schema: ZodType<T>,
): Promise<T> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_BODY_BYTES) throw new HttpError(413, "body too large");
  const text = await request.text();
  if (text.length > MAX_BODY_BYTES) throw new HttpError(413, "body too large");
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    throw new HttpError(400, "body is not JSON");
  }
  return schema.parse(body);
}

/** Runs a handler and turns errors into JSON responses. */
export async function handle(run: () => Promise<Response>): Promise<Response> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof HttpError)
      return jsonError(error.status, error.message);
    if (error instanceof ZodError) {
      return jsonError(400, error.issues.map((i) => i.message).join("; "));
    }
    console.error("API error", error);
    return jsonError(500, "internal error");
  }
}
