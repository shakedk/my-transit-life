// Turns RGBA pixel rows into one zlib stream of PNG-filtered RGB rows, as they arrive.
//
// The same bytes serve both formats: they are a PNG's IDAT data, and a PDF image with
// /FlateDecode and /DecodeParms << /Predictor 15 >> (PNG prediction, a filter byte per row).
// Each row gets the filter (None, Sub, Up, Average, Paeth) whose output has the smallest sum of
// absolute values, libpng's heuristic: flat poster colors then compress several times better.
// Alpha is dropped: the export paints on an opaque paper color. Pure (fflate only): it runs in the
// encoding worker (encode.worker.ts) or, without workers, on the page.

import { Zlib } from 'fflate';

export type CompressionLevel = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

const LEVELS: readonly CompressionLevel[] = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

/** A zlib level from any number (6, the default, for anything out of range). */
export function compressionLevel(level: number): CompressionLevel {
  return LEVELS.find((l) => l === level) ?? 6;
}

/** PNG filter types (per row). */
export const FILTER = { none: 0, sub: 1, up: 2, average: 3, paeth: 4 } as const;

const BPP = 3;

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** The cost of a filtered row: the sum of its bytes read as signed values. */
function cost(row: Uint8Array): number {
  let sum = 0;
  for (let i = 1; i < row.length; i += 1) {
    const v = row[i] ?? 0;
    sum += v < 128 ? v : 256 - v;
  }
  return sum;
}

/**
 * Filters one RGB row with `type` into `out` (out[0] = the filter type). `prev` is the row above
 * (all zero for the first row).
 */
export function filterRow(type: number, cur: Uint8Array, prev: Uint8Array, out: Uint8Array): void {
  out[0] = type;
  const n = cur.length;
  for (let i = 0; i < n; i += 1) {
    const x = cur[i] ?? 0;
    const a = i >= BPP ? (cur[i - BPP] ?? 0) : 0;
    const b = prev[i] ?? 0;
    const c = i >= BPP ? (prev[i - BPP] ?? 0) : 0;
    let p: number;
    switch (type) {
      case FILTER.sub:
        p = a;
        break;
      case FILTER.up:
        p = b;
        break;
      case FILTER.average:
        p = (a + b) >> 1;
        break;
      case FILTER.paeth:
        p = paeth(a, b, c);
        break;
      default:
        p = 0;
    }
    out[i + 1] = (x - p) & 0xff;
  }
}

/** Reverses filterRow (used by tests and the test decoder). */
export function unfilterRow(filtered: Uint8Array, prev: Uint8Array, out: Uint8Array): void {
  const type = filtered[0] ?? 0;
  const n = out.length;
  for (let i = 0; i < n; i += 1) {
    const a = i >= BPP ? (out[i - BPP] ?? 0) : 0;
    const b = prev[i] ?? 0;
    const c = i >= BPP ? (prev[i - BPP] ?? 0) : 0;
    let p: number;
    switch (type) {
      case FILTER.sub:
        p = a;
        break;
      case FILTER.up:
        p = b;
        break;
      case FILTER.average:
        p = (a + b) >> 1;
        break;
      case FILTER.paeth:
        p = paeth(a, b, c);
        break;
      default:
        p = 0;
    }
    out[i] = ((filtered[i + 1] ?? 0) + p) & 0xff;
  }
}

export interface EncoderOptions {
  width: number;
  /** zlib level (default 6). */
  level?: CompressionLevel | undefined;
  /** Receives the zlib stream in pieces, in order; `final` on the last. */
  onData: (chunk: Uint8Array<ArrayBuffer>, final: boolean) => void;
}

/** How many filtered bytes to collect before handing them to zlib. */
const BATCH_BYTES = 1 << 20;

export class ScanlineEncoder {
  readonly width: number;
  private readonly zlib: Zlib;
  private prev: Uint8Array;
  private cur: Uint8Array;
  private readonly candidates: Uint8Array[];
  private batch: Uint8Array;
  private batchUsed = 0;
  private finished = false;
  /** Rows encoded so far. */
  rows = 0;

  constructor(options: EncoderOptions) {
    if (!Number.isInteger(options.width) || options.width < 1) {
      throw new RangeError(`Bad image width ${options.width}`);
    }
    this.width = options.width;
    const stride = options.width * BPP;
    this.prev = new Uint8Array(stride);
    this.cur = new Uint8Array(stride);
    this.candidates = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride + 1));
    this.batch = new Uint8Array(Math.max(BATCH_BYTES, stride + 1));
    this.zlib = new Zlib({ level: options.level ?? 6, mem: 8 }, (chunk, final) =>
      options.onData(chunk, final),
    );
  }

  /**
   * Adds `rows` rows of RGBA pixels (width × rows × 4 bytes, row after row). Any number of rows
   * per call; the stream is the same however the rows are split.
   */
  pushRgba(rgba: Uint8Array | Uint8ClampedArray, rows: number): void {
    if (this.finished) throw new Error('The encoder has finished');
    const rowBytes = this.width * 4;
    if (rgba.length < rows * rowBytes) {
      throw new RangeError(`Expected ${rows * rowBytes} bytes, got ${rgba.length}`);
    }
    for (let r = 0; r < rows; r += 1) {
      const base = r * rowBytes;
      const cur = this.cur;
      for (let x = 0, i = base, o = 0; x < this.width; x += 1, i += 4, o += 3) {
        cur[o] = rgba[i] ?? 0;
        cur[o + 1] = rgba[i + 1] ?? 0;
        cur[o + 2] = rgba[i + 2] ?? 0;
      }
      this.writeRow(this.bestFilter());
      // The row just written becomes the one above; its old buffer takes the next row.
      this.cur = this.prev;
      this.prev = cur;
      this.rows += 1;
    }
  }

  private bestFilter(): Uint8Array {
    let best: Uint8Array | null = null;
    let bestCost = Infinity;
    for (let type = 0; type < this.candidates.length; type += 1) {
      const out = this.candidates[type];
      if (!out) continue;
      filterRow(type, this.cur, this.prev, out);
      const c = cost(out);
      if (c < bestCost) {
        bestCost = c;
        best = out;
        if (c === 0) break;
      }
    }
    if (!best) throw new Error('No filter');
    return best;
  }

  private writeRow(row: Uint8Array): void {
    if (this.batchUsed + row.length > this.batch.length) this.flushBatch(false);
    this.batch.set(row, this.batchUsed);
    this.batchUsed += row.length;
  }

  private flushBatch(final: boolean): void {
    if (this.batchUsed === 0 && !final) return;
    // zlib may keep a reference to what it is given: hand over a copy of the batch.
    this.zlib.push(this.batch.slice(0, this.batchUsed), final);
    this.batchUsed = 0;
  }

  /** Ends the stream (the last onData call has `final` set). */
  finish(): void {
    if (this.finished) return;
    this.finished = true;
    this.flushBatch(true);
  }
}
