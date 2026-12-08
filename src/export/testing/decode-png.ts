// A small PNG reader for tests (Node and e2e): chunks, header, and the RGB pixels of an 8-bit RGB
// PNG like the ones the export writes. It checks every chunk's CRC. Not used by the app.

import { unzlibSync } from 'fflate';
import { crc32, pngChunk } from '../png';
import { unfilterRow } from '../encoder';

export interface PngChunk {
  type: string;
  data: Uint8Array;
}

export interface DecodedPng {
  width: number;
  height: number;
  bitDepth: number;
  colorType: number;
  chunks: PngChunk[];
  /** Pixels per meter from pHYs, or null. */
  ppm: number | null;
  /** iTXt entries. */
  text: Record<string, string>;
  /** RGB, row after row. */
  rgb: Uint8Array;
  /** The filter type each row used. */
  filters: number[];
}

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Reads the chunks and checks the signature and CRCs. */
export function readChunks(bytes: Uint8Array): PngChunk[] {
  SIGNATURE.forEach((b, i) => {
    if (bytes[i] !== b) throw new Error('Not a PNG');
  });
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: PngChunk[] = [];
  let at = 8;
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const type = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const data = bytes.subarray(at + 8, at + 8 + length);
    const crc = view.getUint32(at + 8 + length);
    const expected = new DataView(pngChunk(type, data).buffer).getUint32(8 + length);
    if (crc !== expected || crc !== crc32(bytes.subarray(at + 4, at + 8), data)) {
      throw new Error(`Bad CRC in ${type}`);
    }
    chunks.push({ type, data });
    at += 12 + length;
    if (type === 'IEND') break;
  }
  return chunks;
}

/** Decodes an 8-bit RGB, non-interlaced PNG. */
export function decodePng(bytes: Uint8Array): DecodedPng {
  const chunks = readChunks(bytes);
  const header = chunks[0];
  if (!header || header.type !== 'IHDR') throw new Error('IHDR must come first');
  const h = new DataView(header.data.buffer, header.data.byteOffset, header.data.byteLength);
  const width = h.getUint32(0);
  const height = h.getUint32(4);
  const bitDepth = header.data[8] ?? 0;
  const colorType = header.data[9] ?? 0;
  if (bitDepth !== 8 || colorType !== 2 || header.data[12] !== 0) {
    throw new Error('Only 8-bit RGB, non-interlaced');
  }
  if (chunks.at(-1)?.type !== 'IEND') throw new Error('No IEND');
  const idat = chunks.filter((c) => c.type === 'IDAT');
  const total = idat.reduce((n, c) => n + c.data.length, 0);
  const zlib = new Uint8Array(total);
  let at = 0;
  for (const c of idat) {
    zlib.set(c.data, at);
    at += c.data.length;
  }
  const raw = unzlibSync(zlib);
  const stride = width * 3;
  if (raw.length !== height * (stride + 1)) {
    throw new Error(`Expected ${height * (stride + 1)} bytes of image data, got ${raw.length}`);
  }
  const rgb = new Uint8Array(height * stride);
  const filters: number[] = [];
  let prev = new Uint8Array(stride);
  for (let y = 0; y < height; y += 1) {
    const row = raw.subarray(y * (stride + 1), (y + 1) * (stride + 1));
    filters.push(row[0] ?? -1);
    const out = rgb.subarray(y * stride, (y + 1) * stride);
    unfilterRow(row, prev, out);
    prev = out;
  }
  let ppm: number | null = null;
  const physChunk = chunks.find((c) => c.type === 'pHYs');
  if (physChunk) {
    ppm = new DataView(physChunk.data.buffer, physChunk.data.byteOffset).getUint32(0);
  }
  const text: Record<string, string> = {};
  for (const c of chunks.filter((ch) => ch.type === 'iTXt')) {
    const zero = c.data.indexOf(0);
    const key = String.fromCharCode(...c.data.subarray(0, zero));
    // flag, method, then language tag and translated keyword, each \0-terminated.
    let p = zero + 3;
    p = c.data.indexOf(0, p) + 1;
    p = c.data.indexOf(0, p) + 1;
    text[key] = new TextDecoder().decode(c.data.subarray(p));
  }
  return { width, height, bitDepth, colorType, chunks, ppm, text, rgb, filters };
}
