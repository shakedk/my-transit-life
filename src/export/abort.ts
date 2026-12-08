// Cancellation helpers: every wait in the export races the AbortSignal, so Cancel stops it at the
// next step and the cleanup in exportPoster's `finally` runs.

/** The error a cancelled export rejects with (a DOMException named AbortError, like fetch). */
export function abortError(): DOMException {
  return new DOMException('The export was cancelled', 'AbortError');
}

/** True for the error a cancelled export (or fetch) rejects with. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

export function throwIfAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw abortError();
}

/** Settles like `promise`, or rejects with an AbortError as soon as the signal aborts. */
export function raceAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) {
    promise.catch(() => undefined);
    return Promise.reject(abortError());
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(
          error instanceof Error || error instanceof DOMException
            ? error
            : new Error(String(error)),
        );
      },
    );
  });
}

/** Waits for the next animation frame (deck.gl and the maps update on frames). */
export function nextFrame(signal: AbortSignal): Promise<void> {
  return raceAbort(
    new Promise<void>((resolve) => {
      requestAnimationFrame(() => resolve());
    }),
    signal,
  );
}

/** Waits `ms` milliseconds. */
export function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return raceAbort(
    new Promise<void>((resolve) => {
      setTimeout(resolve, ms);
    }),
    signal,
  );
}
