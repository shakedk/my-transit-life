import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { filterRow, FILTER, ScanlineEncoder, unfilterRow } from './encoder';
import { crc32, idatChunks, ihdr, itxt, pixelsPerMeter, pngChunk, pngParts } from './png';
import { decodePng, readChunks } from './testing/decode-png';

/** A test image: RGBA, opaque, with flat areas, a gradient and noise. */
function image(width: number, height: number, seed = 1): Uint8Array {
  const out = new Uint8Array(width * height * 4);
  let s = seed;
  const rand = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s & 0xff;
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      const zone = (x * 3) / width;
      out[i] = zone < 1 ? 0xf4 : zone < 2 ? (x * 7) & 0xff : rand();
      out[i + 1] = zone < 1 ? 0xf1 : zone < 2 ? (y * 5) & 0xff : rand();
      out[i + 2] = zone < 1 ? 0xea : zone < 2 ? ((x + y) * 3) & 0xff : rand();
      out[i + 3] = 255;
    }
  }
  return out;
}

function rgbOf(rgba: Uint8Array): Uint8Array {
  const out = new Uint8Array((rgba.length / 4) * 3);
  for (let i = 0, o = 0; i < rgba.length; i += 4, o += 3) {
    out[o] = rgba[i] ?? 0;
    out[o + 1] = rgba[i + 1] ?? 0;
    out[o + 2] = rgba[i + 2] ?? 0;
  }
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function encode(rgba: Uint8Array, width: number, height: number, rowsPerPush: number) {
  const parts: Uint8Array[] = [];
  let finals = 0;
  const encoder = new ScanlineEncoder({
    width,
    onData: (chunk, final) => {
      parts.push(chunk);
      if (final) finals += 1;
    },
  });
  for (let y = 0; y < height; y += rowsPerPush) {
    const rows = Math.min(rowsPerPush, height - y);
    encoder.pushRgba(rgba.subarray(y * width * 4, (y + rows) * width * 4), rows);
  }
  encoder.finish();
  expect(finals).toBe(1);
  expect(encoder.rows).toBe(height);
  return parts;
}

describe('CRC-32', () => {
  it('matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
  });

  it('is the same over split input', () => {
    const bytes = image(17, 3);
    expect(crc32(bytes.subarray(0, 50), bytes.subarray(50))).toBe(crc32(bytes));
  });
});

describe('PNG chunks', () => {
  it('rejects bad chunk types and sizes', () => {
    expect(() => pngChunk('ID4T', new Uint8Array(0))).toThrow('Bad PNG chunk type');
    expect(() => ihdr(0, 10)).toThrow(RangeError);
    expect(() => ihdr(1.5, 10)).toThrow(RangeError);
  });

  it('writes the IEND chunk every PNG ends with', () => {
    // Known bytes of an empty IEND chunk.
    expect([...pngChunk('IEND', new Uint8Array(0))]).toEqual([
      0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82,
    ]);
  });

  it('splits a zlib stream into IDAT chunks of at most 1 MiB, keeping every byte', () => {
    const big = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i & 0xff);
    const small = [new Uint8Array([1, 2, 3]), new Uint8Array([4])];
    const chunks = idatChunks([...small, big, ...small]);
    expect(chunks).toHaveLength(3);
    const data = concat(chunks.map((c) => c.subarray(8, c.length - 4)));
    expect(data).toEqual(concat([...small, big, ...small]));
    for (const c of chunks) expect(c.length - 12).toBeLessThanOrEqual(1 << 20);
    expect(idatChunks([])).toEqual([]);
  });

  it('stores UTF-8 text', () => {
    const title = 'Berlin – Schönhauser Allee';
    const chunk = itxt('Title', title);
    expect(String.fromCharCode(...chunk.subarray(4, 8))).toBe('iTXt');
    const file = pngParts({ width: 1, height: 1, dpi: 72, text: { Title: title, Empty: '' } }, [
      concat(encode(new Uint8Array([1, 2, 3, 255]), 1, 1, 1)),
    ]);
    expect(file).toContainEqual(chunk);
    expect(decodePng(concat(file)).text).toEqual({ Title: title });
  });
});

describe('scanline filters', () => {
  it('every filter undoes exactly', () => {
    const width = 13;
    const rgb = rgbOf(image(width, 2, 7));
    const prev = rgb.subarray(0, width * 3);
    const cur = rgb.subarray(width * 3);
    for (const type of Object.values(FILTER)) {
      const filtered = new Uint8Array(width * 3 + 1);
      filterRow(type, cur, prev, filtered);
      expect(filtered[0]).toBe(type);
      const back = new Uint8Array(width * 3);
      unfilterRow(filtered, prev, back);
      expect(back).toEqual(cur);
    }
  });
});

describe('the encoder and the whole PNG', () => {
  it('rejects bad input', () => {
    expect(() => new ScanlineEncoder({ width: 0, onData: () => undefined })).toThrow(RangeError);
    const encoder = new ScanlineEncoder({ width: 4, onData: () => undefined });
    expect(() => encoder.pushRgba(new Uint8Array(4 * 4 * 2 - 1), 2)).toThrow(RangeError);
    encoder.finish();
    expect(() => encoder.pushRgba(new Uint8Array(16), 1)).toThrow('The encoder has finished');
  });

  it('round-trips pixels however the rows are split', () => {
    const width = 61;
    const height = 37;
    const rgba = image(width, height);
    const one = concat(encode(rgba, width, height, 1));
    const many = concat(encode(rgba, width, height, 10));
    const all = concat(encode(rgba, width, height, height));
    // The same filtered rows go in whatever the split, so the inflated data is identical.
    expect(inflateSync(one)).toEqual(inflateSync(many));
    expect(inflateSync(all)).toEqual(inflateSync(many));

    const file = concat(
      pngParts(
        { width, height, dpi: 300, text: { Software: 'Transit Life', Title: 'Test' } },
        encode(rgba, width, height, 8),
      ),
    );
    const png = decodePng(file);
    expect(png.width).toBe(width);
    expect(png.height).toBe(height);
    expect(png.ppm).toBe(pixelsPerMeter(300));
    expect(png.ppm).toBe(11811);
    expect(png.text).toEqual({ Software: 'Transit Life', Title: 'Test' });
    expect(png.rgb).toEqual(rgbOf(rgba));
    expect(readChunks(file).map((c) => c.type)).toEqual([
      'IHDR',
      'pHYs',
      'iTXt',
      'iTXt',
      'IDAT',
      'IEND',
    ]);
  });

  it('picks cheap filters: flat rows compress far below their raw size', () => {
    const width = 400;
    const height = 300;
    const rgba = new Uint8Array(width * height * 4);
    for (let i = 0; i < rgba.length; i += 4) {
      rgba[i] = 0xe9;
      rgba[i + 1] = 0xe5;
      rgba[i + 2] = 0xdc;
      rgba[i + 3] = 255;
    }
    const zlib = concat(encode(rgba, width, height, 64));
    expect(zlib.length).toBeLessThan((width * height * 3) / 200);
    const png = decodePng(concat(pngParts({ width, height, dpi: 150 }, [zlib])));
    // Row 0 has nothing above: Sub wins; later rows repeat: Up (all zero) wins.
    expect(png.filters[0]).toBe(FILTER.sub);
    expect(new Set(png.filters.slice(1))).toEqual(new Set([FILTER.up]));
  });
});
