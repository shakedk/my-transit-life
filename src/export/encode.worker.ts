// The encoding worker: filters and deflates the poster's pixel rows off the page's thread
// (encoder.ts), while the page draws the next band. Messages: encode-protocol.ts.

import { compressionLevel, ScanlineEncoder } from './encoder';
import type { WorkerReply, WorkerRequest } from './encode-protocol';

let encoder: ScanlineEncoder | null = null;

function reply(message: WorkerReply, transfer: Transferable[] = []): void {
  // In a worker, postMessage takes { transfer } (there is no target origin).
  self.postMessage(message, { transfer });
}

self.addEventListener('message', (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  try {
    if (message.type === 'init') {
      encoder = new ScanlineEncoder({
        width: message.width,
        level: compressionLevel(message.level),
        onData: (chunk, final) => reply({ type: 'data', chunk, final }, [chunk.buffer]),
      });
      reply({ type: 'ready' });
    } else if (message.type === 'rows') {
      if (!encoder) throw new Error('The encoder is not started');
      encoder.pushRgba(new Uint8Array(message.rgba), message.rows);
      reply({ type: 'rows', rows: encoder.rows });
    } else {
      if (!encoder) throw new Error('The encoder is not started');
      encoder.finish();
      reply({ type: 'done', rows: encoder.rows });
      encoder = null;
    }
  } catch (error) {
    reply({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
});
