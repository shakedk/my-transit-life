/** An HTTP error from our own API. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly path: string,
  ) {
    super(`${path} failed with HTTP ${status}`);
    this.name = "ApiError";
  }
}

export interface ApiFetchInit extends Omit<RequestInit, "body"> {
  /** Sent as a JSON body. */
  json?: unknown;
}

/**
 * Calls our API and returns the parsed JSON body, or `undefined` for an
 * empty body. Throws `ApiError` for a non-2xx status. Pass `signal` to abort.
 */
export async function apiFetch<T>(
  path: string,
  { json, headers, ...init }: ApiFetchInit = {},
): Promise<T> {
  const response = await fetch(path, {
    ...init,
    headers:
      json === undefined
        ? headers
        : { "Content-Type": "application/json", ...headers },
    body: json === undefined ? undefined : JSON.stringify(json),
  });
  if (!response.ok) {
    throw new ApiError(response.status, path);
  }
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}
