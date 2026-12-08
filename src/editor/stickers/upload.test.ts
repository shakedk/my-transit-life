// The upload checks that run before any decoding: size, magic bytes and the header's pixel size.
// (Decoding and re-encoding run in Chromium: upload.browser.test.ts.)
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_DIMENSION } from '@/domain/stickers';
import { flipBuiltinId, builtinLabel, BUILTIN_STICKERS } from './builtin';
import { readImageSize } from './image-header';
import { checkUploadBytes, UploadError, type UploadProblem } from './upload';

const be32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const le24 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255];
const text = (s: string) => Array.from({ length: s.length }, (_, i) => s.charCodeAt(i));

/** A PNG header (signature + IHDR) claiming width × height. */
export function pngHeader(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...be32(13),
    ...text('IHDR'),
    ...be32(width),
    ...be32(height),
    8,
    6,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
  ]);
}

/** A JPEG header: SOI, an APP0 segment, then SOF0 with the size. */
function jpegHeader(width: number, height: number): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    0x00,
    0x10,
    ...text('JFIF'),
    0,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    0xff,
    0xc0,
    0x00,
    0x11,
    8,
    (height >> 8) & 255,
    height & 255,
    (width >> 8) & 255,
    width & 255,
    3,
    1,
    0x22,
    0,
    2,
    0x11,
    1,
    3,
    0x11,
    1,
  ]);
}

/** An extended (VP8X) WebP header. */
function webpHeader(width: number, height: number): Uint8Array {
  return new Uint8Array([
    ...text('RIFF'),
    30,
    0,
    0,
    0,
    ...text('WEBP'),
    ...text('VP8X'),
    10,
    0,
    0,
    0,
    0x10,
    0,
    0,
    0,
    ...le24(width - 1),
    ...le24(height - 1),
  ]);
}

function problem(bytes: Uint8Array): UploadProblem | 'ok' {
  try {
    checkUploadBytes(bytes);
    return 'ok';
  } catch (error) {
    if (error instanceof UploadError) return error.problem;
    throw error;
  }
}

describe('checkUploadBytes', () => {
  it('rejects empty and oversized data before looking inside', () => {
    expect(problem(new Uint8Array())).toBe('empty');
    const big = new Uint8Array(MAX_UPLOAD_BYTES + 1);
    big.set(pngHeader(10, 10));
    expect(problem(big)).toBe('too-big');
  });

  it('rejects files whose magic bytes are not PNG, JPEG or WebP, whatever they claim', () => {
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');
    expect(problem(svg)).toBe('not-an-image');
    expect(problem(new Uint8Array(text('GIF89a\x01\x00\x01\x00')))).toBe('not-an-image');
    expect(problem(new TextEncoder().encode('<html><img src=x onerror=alert(1)>'))).toBe(
      'not-an-image',
    );
    // An SVG with a PNG-looking start but no PNG signature.
    expect(problem(new Uint8Array([0x89, 0x50, 0x4e, 0x47, ...text('<svg>')]))).toBe(
      'not-an-image',
    );
    // RIFF but not WebP (a WAV file).
    expect(problem(new Uint8Array(text('RIFF\x10\x00\x00\x00WAVEfmt ')))).toBe('not-an-image');
  });

  it('rejects the right magic bytes with a broken header', () => {
    // A PNG signature followed by junk instead of IHDR.
    const fake = new Uint8Array([
      0x89,
      0x50,
      0x4e,
      0x47,
      0x0d,
      0x0a,
      0x1a,
      0x0a,
      ...text('junkjunkjunkjunkjunk'),
    ]);
    expect(problem(fake)).toBe('unreadable');
    expect(problem(new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x00]))).toBe('unreadable');
    expect(problem(new Uint8Array(text('RIFF\x10\x00\x00\x00WEBPjunk')))).toBe('unreadable');
    expect(problem(pngHeader(0, 10))).toBe('unreadable');
  });

  it('rejects images over the pixel cap from the header (no decoding)', () => {
    expect(problem(pngHeader(MAX_UPLOAD_DIMENSION + 1, 10))).toBe('too-many-pixels');
    expect(problem(pngHeader(10, 100_000))).toBe('too-many-pixels');
    expect(problem(jpegHeader(5000, 100))).toBe('too-many-pixels');
    expect(problem(webpHeader(100, 4097))).toBe('too-many-pixels');
  });

  it('accepts PNG, JPEG and WebP headers within the caps', () => {
    expect(checkUploadBytes(pngHeader(640, 480))).toEqual({
      mime: 'image/png',
      width: 640,
      height: 480,
    });
    expect(checkUploadBytes(jpegHeader(MAX_UPLOAD_DIMENSION, 1))).toMatchObject({
      mime: 'image/jpeg',
      width: MAX_UPLOAD_DIMENSION,
    });
    expect(checkUploadBytes(webpHeader(300, 200))).toMatchObject({
      mime: 'image/webp',
      width: 300,
    });
  });
});

describe('readImageSize', () => {
  it('reads lossy and lossless WebP headers', () => {
    const lossy = new Uint8Array([
      ...text('RIFF'),
      0,
      0,
      0,
      0,
      ...text('WEBP'),
      ...text('VP8 '),
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      0x9d,
      0x01,
      0x2a,
      0x40,
      0x01,
      0xf0,
      0x00,
    ]);
    expect(readImageSize(lossy, 'image/webp')).toEqual({ width: 320, height: 240 });
    // VP8L: width-1 and height-1 packed in 14 bits each.
    const w = 100 - 1;
    const h = 50 - 1;
    const bits = w | (h << 14);
    const lossless = new Uint8Array([
      ...text('RIFF'),
      0,
      0,
      0,
      0,
      ...text('WEBP'),
      ...text('VP8L'),
      0,
      0,
      0,
      0,
      0x2f,
      bits & 255,
      (bits >>> 8) & 255,
      (bits >>> 16) & 255,
      (bits >>> 24) & 255,
      0,
      0,
      0,
      0,
      0,
    ]);
    expect(readImageSize(lossless, 'image/webp')).toEqual({ width: 100, height: 50 });
  });

  it('skips JPEG fill bytes and segments it does not need', () => {
    const header = jpegHeader(800, 600);
    const withFill = new Uint8Array([0xff, 0xd8, 0xff, ...header.slice(2)]);
    expect(readImageSize(withFill, 'image/jpeg')).toEqual({ width: 800, height: 600 });
  });
});

describe('built-in stickers', () => {
  it('have slug ids, and flip to a mirrored file and back', () => {
    expect(BUILTIN_STICKERS.length).toBeGreaterThanOrEqual(12);
    for (const { id } of BUILTIN_STICKERS) expect(id).toMatch(/^[a-z0-9]+(?:-[a-z0-9]+)*$/);
    expect(flipBuiltinId('bus')).toBe('bus-flipped');
    expect(flipBuiltinId('bus-flipped')).toBe('bus');
    expect(builtinLabel('bus-flipped')).toBe('Bus (flipped)');
  });
});
