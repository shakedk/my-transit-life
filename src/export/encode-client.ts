// The page's side of the encoder: hands RGBA strips to the encoding worker (transferred, not
// copied), with back-pressure so at most a few strips wait in memory, and collects the zlib
// stream. Without workers (or if the worker fails to start) it encodes on the page instead,
// yielding between strips so the page stays responsive.

import { raceAbort, sleep } from './abort';
import { ScanlineEncoder, type CompressionLevel } from './encoder';
import type { WorkerReply, WorkerRequest } from './encode-protocol';

export type ZlibParts = Uint8Array<ArrayBuffer>[];

export interface StreamEncoder {
  /** Queues `rows` rows of RGBA; resolves when there is room for more. Takes over the buffer. */
  push: (rgba: Uint8ClampedArray<ArrayBuffer>, rows: number) => Promise<void>;
  /** Ends the stream and resolves with it, in pieces. */
  finish: () => Promise<ZlibParts>;
  /** Rows encoded so far. */
  rows: () => number;
  /** True when a worker does the work. */
  inWorker: boolean;
  dispose: () => void;
}

export interface EncoderClientOptions {
  width: number;
  level?: CompressionLevel | undefined;
  /** Try a worker first (default true). */
  useWorker?: boolean | undefined;
  signal: AbortSignal;
}

/** Strips sent to the worker and not yet encoded before push() waits. */
const MAX_IN_FLIGHT = 2;
/** How long a new worker may take to answer before encoding moves to the page. */
const WORKER_START_MS = 10_000;

function inlineEncoder(options: EncoderClientOptions): StreamEncoder {
  const parts: ZlibParts = [];
  const encoder = new ScanlineEncoder({
    width: options.width,
    level: options.level,
    onData: (chunk) => parts.push(chunk),
  });
  return {
    push: async (rgba, rows) => {
      encoder.pushRgba(rgba, rows);
      // Let the page paint and take input between strips.
      await sleep(0, options.signal);
    },
    finish: () => {
      encoder.finish();
      return Promise.resolve(parts);
    },
    rows: () => encoder.rows,
    inWorker: false,
    dispose: () => undefined,
  };
}

async function workerEncoder(options: EncoderClientOptions): Promise<StreamEncoder> {
  const worker = new Worker(new URL('./encode.worker.ts', import.meta.url), {
    type: 'module',
    name: 'transit-life-encoder',
  });
  const parts: ZlibParts = [];
  let rows = 0;
  let inFlight = 0;
  let failure: Error | null = null;
  // Settled by the worker's replies: room for another strip, the end, a failure.
  let onRoom: (() => void) | null = null;
  let onDone: (() => void) | null = null;
  let onFailure: ((error: Error) => void) | null = null;
  let onReady: (() => void) | null = null;

  const fail = (error: Error) => {
    failure = error;
    onFailure?.(error);
    onRoom?.();
  };
  worker.addEventListener('error', (event) => {
    event.preventDefault();
    fail(new Error(event.message || 'The encoding worker failed'));
  });
  worker.addEventListener('message', (event: MessageEvent<WorkerReply>) => {
    const message = event.data;
    if (message.type === 'ready') onReady?.();
    else if (message.type === 'data') parts.push(message.chunk);
    else if (message.type === 'rows') {
      rows = message.rows;
      inFlight -= 1;
      if (inFlight < MAX_IN_FLIGHT) onRoom?.();
    } else if (message.type === 'done') {
      rows = message.rows;
      onDone?.();
    } else fail(new Error(message.message));
  });
  const send = (message: WorkerRequest, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer);
  /** Resolves when the worker answers `set`, rejects when it fails. */
  const until = (set: (resolve: () => void) => void): Promise<void> =>
    new Promise<void>((resolve, reject) => {
      if (failure) {
        reject(failure);
        return;
      }
      onFailure = reject;
      set(resolve);
    });

  try {
    const ready = until((resolve) => {
      onReady = resolve;
    });
    send({ type: 'init', width: options.width, level: options.level ?? 6 });
    await raceAbort(
      Promise.race([
        ready,
        sleep(WORKER_START_MS, options.signal).then(() => {
          throw new Error('The encoding worker did not start');
        }),
      ]),
      options.signal,
    );
  } catch (error) {
    worker.terminate();
    throw error;
  }

  return {
    push: async (rgba, count) => {
      if (failure) throw failure;
      inFlight += 1;
      // Transfer the strip's memory to the worker (a copy only if it is a view of a bigger one).
      const whole = rgba.byteOffset === 0 && rgba.byteLength === rgba.buffer.byteLength;
      const buffer = whole ? rgba.buffer : rgba.slice().buffer;
      send({ type: 'rows', rgba: buffer, rows: count }, [buffer]);
      if (inFlight >= MAX_IN_FLIGHT) {
        await raceAbort(
          until((resolve) => {
            onRoom = resolve;
          }),
          options.signal,
        );
      }
      if (failure) throw failure;
    },
    finish: async () => {
      const done = until((resolve) => {
        onDone = resolve;
      });
      send({ type: 'finish' });
      await raceAbort(done, options.signal);
      return parts;
    },
    rows: () => rows,
    inWorker: true,
    dispose: () => worker.terminate(),
  };
}

/** An encoder for one image: in a worker when possible, else on the page. */
export async function createStreamEncoder(options: EncoderClientOptions): Promise<StreamEncoder> {
  if (options.useWorker !== false && typeof Worker !== 'undefined') {
    try {
      return await workerEncoder(options);
    } catch (error) {
      if (options.signal.aborted) throw error;
      // A worker that cannot start (blocked, old browser): encode on the page instead.
    }
  }
  return inlineEncoder(options);
}
