// Runs in real Chromium: uploads are decoded and re-encoded by the browser, and fakes are refused.
import { describe, expect, it } from 'vitest';
import { MAX_UPLOAD_BYTES, sniffImageType } from '@/domain/stickers';
import { cleanImageBytes, cleanUpload, STICKER_MAX_SIDE, UploadError } from './upload';

/** A real image of `width` × `height`, left half red and right half blue. */
async function image(width: number, height: number, type = 'image/png'): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  context.fillStyle = '#ff0000';
  context.fillRect(0, 0, width / 2, height);
  context.fillStyle = '#0000ff';
  context.fillRect(width / 2, 0, width / 2, height);
  return canvas.convertToBlob({ type });
}

async function problem(file: Blob): Promise<string> {
  try {
    await cleanUpload(file);
    return 'ok';
  } catch (error) {
    if (error instanceof UploadError) return error.problem;
    throw error;
  }
}

async function leftPixel(bytes: ArrayBuffer, mime: string): Promise<number[]> {
  const bitmap = await createImageBitmap(new Blob([bytes], { type: mime }));
  const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no 2d context');
  context.drawImage(bitmap, 0, 0);
  return [...context.getImageData(1, Math.floor(bitmap.height / 2), 1, 1).data];
}

describe('cleanUpload', () => {
  it('refuses empty, oversized and non-image files before decoding', async () => {
    expect(await problem(new Blob([]))).toBe('empty');
    expect(await problem(new Blob([new Uint8Array(MAX_UPLOAD_BYTES + 1)]))).toBe('too-big');
    const svg = new File(
      ['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'],
      'cat.png',
      {
        type: 'image/png',
      },
    );
    expect(await problem(svg)).toBe('not-an-image');
  });

  it('refuses a file with real magic bytes and a real header but a broken body', async () => {
    const real = new Uint8Array(await (await image(8, 8)).arrayBuffer());
    // Keep the signature and the IHDR chunk, then garbage.
    const broken = new Uint8Array(real.length);
    broken.set(real.subarray(0, 33));
    broken.fill(0x41, 33);
    expect(sniffImageType(broken)).toBe('image/png');
    expect(await problem(new Blob([broken]))).toBe('unreadable');
  });

  it('decodes PNG, JPEG and WebP and re-encodes them as our own PNG', async () => {
    for (const type of ['image/png', 'image/jpeg', 'image/webp']) {
      // eslint-disable-next-line no-await-in-loop
      const clean = await cleanUpload(await image(40, 20, type));
      expect(clean).toMatchObject({ mime: 'image/png', width: 40, height: 20 });
      expect(sniffImageType(new Uint8Array(clean.bytes))).toBe('image/png');
    }
  });

  it('scales large images down to STICKER_MAX_SIDE', async () => {
    const clean = await cleanUpload(await image(4000, 1000));
    expect(clean.width).toBe(STICKER_MAX_SIDE);
    expect(clean.height).toBe(STICKER_MAX_SIDE / 4);
  });

  it('mirrors an image (used by "flip")', async () => {
    const bytes = new Uint8Array(await (await image(20, 10)).arrayBuffer());
    const plain = await cleanImageBytes(bytes);
    const mirrored = await cleanImageBytes(bytes, { mirror: true });
    expect((await leftPixel(plain.bytes, plain.mime)).slice(0, 3)).toEqual([255, 0, 0]);
    expect((await leftPixel(mirrored.bytes, mirrored.mime)).slice(0, 3)).toEqual([0, 0, 255]);
  });
});
