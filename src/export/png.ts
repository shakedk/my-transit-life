// A streaming PNG writer: the file is a list of byte chunks (a Blob's parts), so a poster of
// hundreds of megapixels never sits in memory uncompressed. The pixel data comes from the
// encoder (encoder.ts) as one zlib stream of filtered RGB rows; this file wraps it in PNG chunks:
//   signature · IHDR (size, 8-bit RGB) · pHYs (the DPI, so print apps get the physical size)
//   · iTXt (title, software, credits) · IDAT … · IEND
// Spec: https://www.w3.org/TR/png-3/ . Pure: runs in Node, a worker or the page.

/** Bytes backed by a plain ArrayBuffer (what Blob accepts). */
export type Bytes = Uint8Array<ArrayBuffer>;

const SIGNATURE: Bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

let crcTable: Uint32Array | null = null;

function table(): Uint32Array {
  if (crcTable) return crcTable;
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  crcTable = t;
  return t;
}

/** Continues a CRC-32 (PNG's, ISO 3309) over `bytes`. Start with 0xffffffff, finish with ~. */
export function crc32Update(crc: number, bytes: Uint8Array): number {
  const t = table();
  let c = crc;
  for (let i = 0; i < bytes.length; i += 1) {
    c = (t[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
  }
  return c;
}

/** The CRC-32 of some byte arrays, in order. */
export function crc32(...parts: Uint8Array[]): number {
  let c = 0xffffffff;
  for (const part of parts) c = crc32Update(c, part);
  return (c ^ 0xffffffff) >>> 0;
}

const ascii = (text: string): Bytes => {
  const out = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i += 1) out[i] = text.charCodeAt(i) & 0x7f;
  return out;
};

function u32(value: number): Bytes {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, value >>> 0);
  return out;
}

/** One PNG chunk: length, type, data, CRC (over type and data). */
export function pngChunk(type: string, data: Uint8Array): Bytes {
  if (!/^[A-Za-z]{4}$/.test(type)) throw new Error(`Bad PNG chunk type ${type}`);
  const typeBytes = ascii(type);
  const out = new Uint8Array(12 + data.length);
  out.set(u32(data.length), 0);
  out.set(typeBytes, 4);
  out.set(data, 8);
  out.set(u32(crc32(typeBytes, data)), 8 + data.length);
  return out;
}

/** IHDR for 8-bit RGB (color type 2), no interlace. */
export function ihdr(width: number, height: number): Bytes {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new RangeError(`Bad PNG size ${width} × ${height}`);
  }
  if (width > 0x7fffffff || height > 0x7fffffff) throw new RangeError('PNG too large');
  const data = new Uint8Array(13);
  const view = new DataView(data.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  data[8] = 8; // bit depth
  data[9] = 2; // color type: RGB
  data[10] = 0; // compression: deflate
  data[11] = 0; // filter method: adaptive (per-row filter byte)
  data[12] = 0; // no interlace
  return pngChunk('IHDR', data);
}

/** Pixels per meter for a DPI (300 dpi → 11,811). */
export function pixelsPerMeter(dpi: number): number {
  return Math.round(dpi / 0.0254);
}

/** pHYs: the physical pixel size, so print and image apps know the DPI. */
export function phys(dpi: number): Bytes {
  const data = new Uint8Array(9);
  const view = new DataView(data.buffer);
  const ppm = pixelsPerMeter(dpi);
  view.setUint32(0, ppm);
  view.setUint32(4, ppm);
  data[8] = 1; // unit: meter
  return pngChunk('pHYs', data);
}

/** iTXt: an uncompressed UTF-8 text entry (keyword in Latin-1, 1–79 chars). */
export function itxt(keyword: string, text: string): Bytes {
  const key = ascii(keyword.slice(0, 79));
  const value = new TextEncoder().encode(text);
  // keyword \0 compressionFlag(0) compressionMethod(0) languageTag \0 translatedKeyword \0 text
  const data = new Uint8Array(key.length + 5 + value.length);
  data.set(key, 0);
  let at = key.length;
  data[at++] = 0;
  data[at++] = 0;
  data[at++] = 0;
  data[at++] = 0; // empty language tag
  data[at++] = 0; // empty translated keyword
  data.set(value, at);
  return pngChunk('iTXt', data);
}

export interface PngHeaderOptions {
  width: number;
  height: number;
  dpi: number;
  /** Text entries (Title, Software, Copyright …), written as iTXt. */
  text?: Readonly<Record<string, string>> | undefined;
}

/** Everything before the image data: signature, IHDR, pHYs, text. */
export function pngHeader(options: PngHeaderOptions): Bytes[] {
  const parts = [SIGNATURE, ihdr(options.width, options.height), phys(options.dpi)];
  for (const [key, value] of Object.entries(options.text ?? {})) {
    if (value) parts.push(itxt(key, value));
  }
  return parts;
}

/** The end of the file. */
export function iend(): Bytes {
  return pngChunk('IEND', new Uint8Array(0));
}

/** Largest IDAT payload we write (decoders accept any split; this keeps chunks a sane size). */
const IDAT_MAX = 1 << 20;

/**
 * Wraps a zlib stream, given in pieces, into IDAT chunks of at most 1 MiB. Small pieces are
 * joined so the file does not carry a chunk header every few bytes.
 */
export function idatChunks(zlibParts: readonly Uint8Array[]): Bytes[] {
  const out: Bytes[] = [];
  let pending: Uint8Array[] = [];
  let pendingSize = 0;
  const flush = () => {
    if (pendingSize === 0) return;
    const data = new Uint8Array(pendingSize);
    let at = 0;
    for (const p of pending) {
      data.set(p, at);
      at += p.length;
    }
    out.push(pngChunk('IDAT', data));
    pending = [];
    pendingSize = 0;
  };
  for (const part of zlibParts) {
    for (let start = 0; start < part.length;) {
      const take = Math.min(part.length - start, IDAT_MAX - pendingSize);
      pending.push(start === 0 && take === part.length ? part : part.subarray(start, start + take));
      pendingSize += take;
      start += take;
      if (pendingSize >= IDAT_MAX) flush();
    }
  }
  flush();
  return out;
}

/** A whole PNG file's parts, from the header options and the encoder's zlib stream. */
export function pngParts(options: PngHeaderOptions, zlibParts: readonly Uint8Array[]): Bytes[] {
  return [...pngHeader(options), ...idatChunks(zlibParts), iend()];
}
