// Small helpers for the upstream clients (transitland/client.ts, geoapify/client.ts).

/** True for the error a fetch or a read throws when its AbortSignal.timeout() fires. */
export function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'name' in error
    ? error.name === 'TimeoutError'
    : false;
}

/** The body as text, refusing more than `maxBytes` (throws a RangeError). */
export async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) throw new RangeError('too large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    // Chunks arrive one after the other: there is nothing to run in parallel here.
    // oxlint-disable-next-line no-await-in-loop
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) break;
    chunks.push(value);
  }
  if (total > maxBytes) {
    await reader.cancel();
    throw new RangeError('too large');
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}
