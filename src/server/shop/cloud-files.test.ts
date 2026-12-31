import { describe, expect, it } from 'vitest';
import {
  cloudFileStore,
  PARTNER_LINK_MS,
  UPLOAD_LINK_MS,
  type BucketFile,
  type BucketLike,
} from './cloud-files';
import { pngHeader } from './testing';

const NOW = Date.parse('2026-12-31T12:00:00Z');

/** A bucket in memory that records the links it signs. */
function fakeBucket() {
  const objects = new Map<string, Uint8Array>();
  const signed: { name: string; config: Parameters<BucketFile['getSignedUrl']>[0] }[] = [];
  const downloads: { name: string; range: { start: number; end: number } | null }[] = [];
  const bucket: BucketLike = {
    file(name) {
      return {
        getSignedUrl(config) {
          signed.push({ name, config });
          return Promise.resolve([`https://storage.googleapis.com/b/${name}?${config.action}`]);
        },
        save(data) {
          objects.set(name, data);
          return Promise.resolve();
        },
        exists: () => Promise.resolve([objects.has(name)]),
        getMetadata: () => Promise.resolve([{ size: String(objects.get(name)?.length ?? 0) }]),
        download(options) {
          downloads.push({ name, range: options ?? null });
          const data = objects.get(name) ?? new Uint8Array();
          return Promise.resolve([options ? data.subarray(options.start, options.end + 1) : data]);
        },
      };
    },
  };
  return { bucket, objects, signed, downloads };
}

describe('the Cloud Storage print file store', () => {
  it('gives the browser a 30-minute PNG upload link with the size cap in its signature', async () => {
    const { bucket, signed } = fakeBucket();
    const target = await cloudFileStore(bucket, () => NOW).uploadTarget('order1', 1000);
    expect(target).toEqual({
      url: 'https://storage.googleapis.com/b/print-files/order1.png?write',
      headers: { 'x-goog-content-length-range': '0,1000' },
      direct: true,
    });
    expect(signed[0]?.config).toEqual({
      version: 'v4',
      action: 'write',
      expires: NOW + UPLOAD_LINK_MS,
      contentType: 'image/png',
      extensionHeaders: { 'x-goog-content-length-range': '0,1000' },
    });
  });

  it('reads the size and first bytes of an uploaded file, and nothing when there is none', async () => {
    const { bucket, objects } = fakeBucket();
    const store = cloudFileStore(bucket);
    expect(await store.peek('order1')).toBeNull();
    objects.set('print-files/order1.png', pngHeader(2480, 3508, 1000));
    const peek = await store.peek('order1');
    expect(peek?.key).toBe('print-files/order1.png');
    expect(peek?.bytes).toBe(1033);
    expect(peek?.head.length).toBe(33);
  });

  it('keeps files the server puts, and gives the print partner a 7-day download link', async () => {
    const { bucket, signed } = fakeBucket();
    const store = cloudFileStore(bucket, () => NOW);
    expect(store.publicUrls).toBe(true);
    const key = await store.put('order1', pngHeader(1, 1));
    expect(await store.get(key)).toEqual(pngHeader(1, 1));
    expect(await store.get('print-files/none.png')).toBeNull();
    expect(await store.partnerUrl(key)).toBe(
      'https://storage.googleapis.com/b/print-files/order1.png?read',
    );
    expect(signed.at(-1)?.config).toEqual({
      version: 'v4',
      action: 'read',
      expires: NOW + PARTNER_LINK_MS,
    });
  });

  it('downloads only the head of a large file', async () => {
    const { bucket, objects, downloads } = fakeBucket();
    objects.set('print-files/big.png', pngHeader(10, 10, 5_000_000));
    await cloudFileStore(bucket).peek('big');
    expect(downloads).toEqual([{ name: 'print-files/big.png', range: { start: 0, end: 32 } }]);
  });
});
