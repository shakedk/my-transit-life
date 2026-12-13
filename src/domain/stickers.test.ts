import { describe, expect, it } from 'vitest';
import { builtinStickerIdSchema, builtinStickerUrl, sniffImageType } from './stickers';

const bytes = (...b: number[]): Uint8Array => new Uint8Array(b);

describe('sniffImageType', () => {
  it('rejects empty, short and unknown data', () => {
    expect(sniffImageType(bytes())).toBeNull();
    expect(sniffImageType(bytes(0x89, 0x50))).toBeNull();
    expect(sniffImageType(bytes(0x47, 0x49, 0x46, 0x38, 0x39, 0x61))).toBeNull(); // GIF
    expect(
      sniffImageType(new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg">')),
    ).toBeNull();
    // RIFF but not WEBP (a WAV file)
    expect(sniffImageType(new TextEncoder().encode('RIFF\0\0\0\0WAVEfmt '))).toBeNull();
  });

  it('recognizes PNG, JPEG and WebP by their magic bytes', () => {
    expect(sniffImageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe(
      'image/png',
    );
    expect(sniffImageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(sniffImageType(new TextEncoder().encode('RIFF\x10\0\0\0WEBPVP8 '))).toBe('image/webp');
  });
});

describe('built-in sticker ids', () => {
  it('allow slugs only, so the URL stays under /stickers', () => {
    const bad = ['', '../secret', 'a/b', 'A', 'a b', 'a.svg', '-a', 'a-'];
    expect(bad.map((id) => [id, builtinStickerIdSchema.safeParse(id).success])).toEqual(
      bad.map((id) => [id, false]),
    );
    expect(builtinStickerUrl(builtinStickerIdSchema.parse('tram-front'))).toBe(
      '/stickers/tram-front.svg',
    );
  });
});
