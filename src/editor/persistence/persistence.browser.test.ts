// Runs in real Chromium: posters, uploaded images and preferences in IndexedDB. Every record read
// back goes through the schema, so a damaged or newer record is reported, never loaded.
import { clear, set } from 'idb-keyval';
import { beforeEach, describe, expect, it } from 'vitest';
import { addSticker, setTitle } from '../actions';
import { SAMPLE_NETWORK, LIVE_NETWORK, testPoster } from '../testing/fixtures';
import { collectUnusedAssets, getAsset, putAsset } from './assets';
import { assetsStore, postersStore, prefsStore } from './db';
import {
  cleanUpAssets,
  deletePoster,
  duplicatePoster,
  listPosters,
  loadPoster,
  savePoster,
} from './posters';
import { recentNetworks, rememberNetwork } from './prefs';

const PNG = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAAMIM/4EAAB/uBfsL2WiLAAAAAElFTkSuQmCC',
  ),
  (c) => c.charCodeAt(0),
);
const image = () => ({
  mime: 'image/png' as const,
  width: 2,
  height: 2,
  bytes: PNG.slice().buffer,
});

beforeEach(async () => {
  await Promise.all([clear(postersStore()), clear(assetsStore()), clear(prefsStore())]);
});

describe('posters in IndexedDB', () => {
  it('saves and loads a poster, stamping updatedAt', async () => {
    const poster = setTitle(testPoster('p1'), 'Hello');
    const saved = await savePoster(poster, new Date('2026-12-09T08:00:00Z'));
    expect(saved.ok).toBe(true);
    const loaded = await loadPoster('p1');
    expect(loaded.status).toBe('found');
    if (loaded.status !== 'found') return;
    expect(loaded.poster.text.title).toBe('Hello');
    expect(loaded.poster.updatedAt).toBe('2026-12-09T08:00:00.000Z');
  });

  it('reports a missing poster, and refuses to save a broken one', async () => {
    expect(await loadPoster('nope')).toEqual({ status: 'missing' });
    const broken = { ...testPoster('p2'), name: 'x'.repeat(10_000) };
    const saved = await savePoster(broken);
    expect(saved.ok).toBe(false);
    expect(await loadPoster('p2')).toEqual({ status: 'missing' });
  });

  it('reports damaged and newer records instead of loading them', async () => {
    await set('newer', { ...testPoster('newer'), schemaVersion: 99 }, postersStore());
    await set('junk', '<script>alert(1)</script>', postersStore());
    const newer = await loadPoster('newer');
    expect(newer.status === 'invalid' && newer.error).toMatch(/newer version/);
    const junk = await loadPoster('junk');
    expect(junk.status).toBe('invalid');
    await savePoster(testPoster('good'));
    const rows = await listPosters();
    // Readable ones first, then the unreadable ones (in key order).
    expect(rows.map((r) => (r.ok ? r.poster.id : `bad:${r.id}`))).toEqual([
      'good',
      'bad:junk',
      'bad:newer',
    ]);
  });

  it('lists newest first, duplicates under a new id, deletes', async () => {
    await savePoster(testPoster('old'), new Date('2026-01-01T00:00:00Z'));
    await savePoster(testPoster('new'), new Date('2026-06-01T00:00:00Z'));
    expect((await listPosters()).map((r) => r.ok && r.poster.id)).toEqual(['new', 'old']);
    const copy = await duplicatePoster('old', new Date('2026-12-01T00:00:00Z'));
    expect(copy?.name).toBe('Copy of Untitled poster');
    expect(copy?.id).not.toBe('old');
    expect(await duplicatePoster('missing')).toBeNull();
    await deletePoster('old');
    expect((await listPosters()).map((r) => r.ok && r.poster.id)).toEqual([copy?.id, 'new']);
  });
});

describe('uploaded images in IndexedDB', () => {
  it('stores and reads images, and refuses tampered records', async () => {
    const asset = await putAsset(image());
    expect((await getAsset(asset.id))?.mime).toBe('image/png');
    // Same record, bytes swapped for an SVG: refused on read.
    const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>');
    await set(asset.id, { ...asset, bytes: svg.buffer }, assetsStore());
    expect(await getAsset(asset.id)).toBeNull();
    await set('weird', { id: 'weird', mime: 'image/svg+xml' }, assetsStore());
    expect(await getAsset('weird')).toBeNull();
  });

  it('cleans up images no saved poster uses, after the grace period', async () => {
    const used = await putAsset(image());
    const unused = await putAsset(image());
    const poster = addSticker(testPoster('p'), {
      id: 's1',
      source: { kind: 'upload', assetId: used.id, mime: 'image/png', width: 2, height: 2 },
      x: 0.5,
      y: 0.5,
      size: 0.1,
      rotation: 0,
    });
    await savePoster(poster);
    // Within the grace period nothing goes.
    expect(await cleanUpAssets()).toBe(0);
    expect(await cleanUpAssets(-1)).toBe(1);
    expect(await getAsset(used.id)).not.toBeNull();
    expect(await getAsset(unused.id)).toBeNull();
    // Deleting the poster frees its image too.
    await deletePoster('p');
    expect(await collectUnusedAssets(new Set(), -1)).toBe(1);
  });
});

describe('recent networks', () => {
  it('keeps the latest first, without duplicates, and ignores junk', async () => {
    expect(await recentNetworks()).toEqual([]);
    await rememberNetwork(SAMPLE_NETWORK);
    await rememberNetwork(LIVE_NETWORK);
    await rememberNetwork(SAMPLE_NETWORK);
    expect((await recentNetworks()).map((n) => n.id)).toEqual([SAMPLE_NETWORK.id, LIVE_NETWORK.id]);
    await set('recent-networks', [{ id: '../../etc' }], prefsStore());
    expect(await recentNetworks()).toEqual([]);
  });
});
