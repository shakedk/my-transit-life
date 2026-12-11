// Reading poster files: bad files first. The image re-encoding itself runs in Chromium
// (src/editor/io/import.browser.test.ts); here the image step only checks the header.
import { describe, expect, it } from 'vitest';
import { addRoute, addSticker, setNetwork } from '../actions';
import { checkUploadBytes, type CleanImage } from '../stickers/upload';
import { pngHeader } from '../stickers/upload.test';
import {
  fixturePosterRoute,
  fixturePosterStops,
  SAMPLE_NETWORK,
  testPoster,
} from '../testing/fixtures';
import {
  buildPosterFile,
  fromBase64,
  importPosterFile,
  MAX_IMPORT_BYTES,
  posterFileName,
  readPosterFile,
  toBase64,
} from './poster-file';

/** A Blob that claims to be over the cap (and fails if anyone reads it). */
class HugeBlob extends Blob {
  override get size(): number {
    return MAX_IMPORT_BYTES + 1;
  }
  override text(): Promise<string> {
    return Promise.reject(new Error('should not be read'));
  }
}

const json = (value: unknown) => new Blob([JSON.stringify(value)], { type: 'application/json' });

async function errorOf(file: Blob): Promise<string> {
  const result = await readPosterFile(file);
  return result.ok ? 'ok' : result.error;
}

function posterWithEverything() {
  let poster = setNetwork(testPoster(), SAMPLE_NETWORK);
  poster = addRoute(poster, fixturePosterRoute(0), fixturePosterStops(0));
  poster = addSticker(poster, {
    id: 'st1',
    source: { kind: 'builtin', id: 'heart' },
    x: 0.2,
    y: 0.2,
    size: 0.1,
    rotation: 0,
  });
  return addSticker(poster, {
    id: 'st2',
    source: { kind: 'upload', assetId: 'asset-1', mime: 'image/png', width: 64, height: 32 },
    x: 0.8,
    y: 0.8,
    size: 0.1,
    rotation: 15,
  });
}

/** Stand-ins for the browser steps: the real header check, and an in-memory "store". */
function deps() {
  let n = 0;
  const stored: CleanImage[] = [];
  return {
    stored,
    cleanImage: (bytes: Uint8Array): Promise<CleanImage> => {
      const header = checkUploadBytes(bytes);
      return Promise.resolve({ ...header, bytes: bytes.slice().buffer });
    },
    storeImage: (image: CleanImage) => {
      stored.push(image);
      n += 1;
      return Promise.resolve({ id: `new-${n}`, mime: image.mime, width: 16, height: 8 });
    },
  };
}

describe('readPosterFile', () => {
  it('rejects empty, oversized and non-JSON files with a friendly message', async () => {
    expect(await errorOf(new Blob([]))).toMatch(/empty/);
    expect(await errorOf(new HugeBlob())).toMatch(/too big/);
    expect(await errorOf(new Blob(['{ not json']))).toMatch(/not valid JSON/);
    expect(await errorOf(new Blob(['<svg onload="alert(1)"/>']))).toMatch(/not valid JSON/);
  });

  it('rejects JSON that is not a poster file', async () => {
    const values = [null, 42, 'poster', [], {}, { format: 'something-else', poster: {} }];
    const errors = await Promise.all(values.map((value) => errorOf(json(value))));
    expect(new Set(errors)).toEqual(new Set(['Not a Transit Life poster file.']));
  });

  it('rejects a poster file whose poster is broken, naming the problem', async () => {
    const poster = { ...testPoster(), text: { title: 'x'.repeat(10_000), subtitle: '' } };
    const error = await errorOf(json({ format: 'transit-life-poster', poster, assets: [] }));
    expect(error).toMatch(/^Not a valid poster\. text\.title/);
    const noVersion = { ...testPoster(), schemaVersion: undefined };
    expect(
      await errorOf(json({ format: 'transit-life-poster', poster: noVersion, assets: [] })),
    ).toMatch(/schemaVersion/);
  });

  it('says so when the file comes from a newer version', async () => {
    const poster = { ...testPoster(), schemaVersion: 99 };
    expect(await errorOf(json({ format: 'transit-life-poster', poster, assets: [] }))).toMatch(
      /newer version/,
    );
  });

  it('rejects assets that are not base64 or are too many', async () => {
    const poster = testPoster();
    const bad = {
      format: 'transit-life-poster',
      poster,
      assets: [{ id: 'a', mime: 'image/png', base64: '<script>' }],
    };
    expect(await errorOf(json(bad))).toBe('Not a Transit Life poster file.');
    const svg = {
      format: 'transit-life-poster',
      poster,
      assets: [{ id: 'a', mime: 'image/svg+xml', base64: '' }],
    };
    expect(await errorOf(json(svg))).toBe('Not a Transit Life poster file.');
  });

  it('reads back what buildPosterFile wrote', async () => {
    const poster = posterWithEverything();
    const png = pngHeader(64, 32);
    const file = await buildPosterFile(poster, (id) =>
      Promise.resolve(
        id === 'asset-1'
          ? {
              id,
              mime: 'image/png',
              width: 64,
              height: 32,
              bytes: png.slice().buffer,
              createdAt: 0,
            }
          : null,
      ),
    );
    expect(file.assets).toHaveLength(1);
    const result = await readPosterFile(json(file));
    expect(result.ok && result.value.poster).toEqual(poster);
  });
});

describe('importPosterFile', () => {
  it('gives the poster and its images new ids, and remaps the stickers', async () => {
    const poster = posterWithEverything();
    const d = deps();
    const imported = await importPosterFile(
      {
        format: 'transit-life-poster',
        poster,
        assets: [{ id: 'asset-1', mime: 'image/png', base64: toBase64(pngHeader(64, 32)) }],
      },
      d,
    );
    expect(imported.warnings).toEqual([]);
    expect(imported.poster.id).not.toBe(poster.id);
    expect(imported.poster.routes).toEqual(poster.routes);
    expect(imported.poster.stickers[1]?.source).toEqual({
      kind: 'upload',
      assetId: 'new-1',
      mime: 'image/png',
      width: 16,
      height: 8,
    });
    expect(d.stored).toHaveLength(1);
  });

  it('drops stickers whose image is missing or fake, with a warning', async () => {
    const poster = posterWithEverything();
    const svgBytes = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    const cases = [[], [{ id: 'asset-1', mime: 'image/png' as const, base64: toBase64(svgBytes) }]];
    const results = await Promise.all(
      cases.map(async (assets) => {
        const d = deps();
        const imported = await importPosterFile(
          { format: 'transit-life-poster', poster, assets },
          d,
        );
        return { imported, stored: d.stored.length };
      }),
    );
    for (const { imported, stored } of results) {
      expect(imported.poster.stickers.map((s) => s.id)).toEqual(['st1']);
      expect(imported.warnings[0]).toMatch(/One sticker was left out/);
      expect(stored).toBe(0);
    }
  });
});

describe('helpers', () => {
  it('round-trips base64 and rejects junk', () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    expect(fromBase64(toBase64(bytes))).toEqual(bytes);
    expect(fromBase64('***')).toBeNull();
  });

  it('makes safe file names', () => {
    const poster = { ...testPoster(), name: 'Berlin: U-Bahn & Straßenbahn ../../etc' };
    expect(posterFileName(poster)).toBe('berlin-u-bahn-stra-enbahn-etc.transit-life.json');
    expect(posterFileName({ ...poster, name: '!!!' })).toBe('poster.transit-life.json');
  });
});
