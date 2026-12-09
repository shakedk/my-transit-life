// Messages between the page (encode-client.ts) and the encoding worker (encode.worker.ts).

export type WorkerRequest =
  | { type: 'init'; width: number; level: number }
  /** RGBA rows, row after row; the buffer is transferred. */
  | { type: 'rows'; rgba: ArrayBuffer; rows: number }
  | { type: 'finish' };

export type WorkerReply =
  | { type: 'ready' }
  /** A piece of the zlib stream (transferred), in order. */
  | { type: 'data'; chunk: Uint8Array<ArrayBuffer>; final: boolean }
  /** Rows encoded so far (one reply per `rows` request). */
  | { type: 'rows'; rows: number }
  | { type: 'done'; rows: number }
  | { type: 'error'; message: string };
