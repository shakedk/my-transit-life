import { describe, expect, it } from 'vitest';
import {
  createPoster,
  DEFAULT_BASEMAP,
  parsePoster,
  parsePosterFile,
  PLAIN_BASEMAP,
  POSTER_LIMITS,
  POSTER_SCHEMA_VERSION,
  posterSchema,
  type Poster,
  type PosterRoute,
  type PosterStop,
} from './poster';

const NOW = new Date('2026-12-08T12:00:00.000Z');

function route(id: string, points = 2): PosterRoute {
  const line: [number, number][] = [];
  for (let i = 0; i < points; i++) line.push([13.4 + i * 1e-5, 52.5]);
  return {
    id,
    onestopId: 'r-u33dc1-m10',
    shortName: 'M10',
    name: 'Hauptbahnhof – Warschauer Str.',
    mode: 'tram',
    color: '#d1001f',
    geometry: { type: 'MultiLineString', coordinates: [line] },
  };
}

/** A route with two lines of `points` points each. */
function bigRoute(id: string, points: number): PosterRoute {
  const r = route(id, points);
  const line = r.geometry.coordinates[0] ?? [];
  return { ...r, geometry: { type: 'MultiLineString', coordinates: [line, line] } };
}

function stop(id: string): PosterStop {
  return {
    id,
    name: 'Invalidenpark',
    position: [13.38, 52.53],
    routeIds: ['174089288'],
    dot: null,
    label: { text: 'Invalidenpark', visible: true, offset: [12, -4], anchor: 'start' },
  };
}

function fullPoster(): Poster {
  return {
    ...createPoster({ id: 'poster-1', now: NOW }),
    network: {
      source: 'sample',
      id: 'o-u33d-berlinerverkehrsbetriebe',
      name: 'BVG',
      attribution: 'Data source: DELFI e.V., CC BY 4.0',
    },
    routes: [route('174089288')],
    stops: [stop('s-u33dcnrer1-suschönhauseralleeberlin')],
    basemap: { kind: 'mapbox', styleId: 'mapbox/light-v11', fallbackColor: '#eeeeee' },
    stickers: [
      {
        id: 'st-1',
        source: { kind: 'builtin', id: 'heart' },
        x: 0.5,
        y: 0.2,
        size: 0.1,
        rotation: 15,
      },
      {
        id: 'st-2',
        source: { kind: 'upload', assetId: 'asset-1', mime: 'image/png', width: 64, height: 64 },
        x: 0.1,
        y: 0.9,
        size: 0.05,
        rotation: -90,
      },
    ],
    text: { title: 'M10', subtitle: 'Berlin' },
  };
}

/** Walks `path` inside `root` and returns the object holding the last key. */
function parentOf(root: unknown, path: readonly (string | number)[]): object {
  let target: unknown = root;
  for (const key of path.slice(0, -1)) {
    if (typeof target !== 'object' || target === null)
      throw new Error(`bad path ${path.join('.')}`);
    target = Reflect.get(target, key);
  }
  if (typeof target !== 'object' || target === null) throw new Error(`bad path ${path.join('.')}`);
  return target;
}

/** A full poster with the value at `path` replaced: a broken copy for a test. */
function withValue(path: readonly (string | number)[], value: unknown): unknown {
  const copy = structuredClone(fullPoster());
  Reflect.set(parentOf(copy, path), path.at(-1) ?? '', value);
  return copy;
}

/** A full poster with the key at `path` removed. */
function without(path: readonly (string | number)[]): unknown {
  const copy = structuredClone(fullPoster());
  Reflect.deleteProperty(parentOf(copy, path), path.at(-1) ?? '');
  return copy;
}

/** For each value, whether the poster with that value at `path` is accepted. */
function acceptance(path: readonly (string | number)[], values: readonly unknown[]): unknown[] {
  return values.map((value) => [value, parsePoster(withValue(path, value)).ok]);
}

describe('parsePoster: bad input first', () => {
  it.each([
    ['null', null],
    ['undefined', undefined],
    ['a number', 42],
    ['a string', 'poster'],
    ['an array', []],
    ['an empty object', {}],
  ])('rejects %s with a readable message', (_, input) => {
    expect(parsePoster(input)).toEqual({
      ok: false,
      error: expect.stringMatching(/^Not a poster/),
    });
  });

  it('rejects a newer schema version with a clear message', () => {
    expect(parsePoster(withValue(['schemaVersion'], POSTER_SCHEMA_VERSION + 1))).toEqual({
      ok: false,
      error: 'This poster was made by a newer version of Transit Life.',
    });
  });

  it('rejects a wrong field and names its path', () => {
    expect(parsePoster(withValue(['layout', 'paper'], 'A9'))).toEqual({
      ok: false,
      error: expect.stringContaining('layout.paper'),
    });
  });

  it.each([['palette'], ['view'], ['routes'], ['basemap']])(
    'rejects a poster without %s',
    (key) => {
      expect(parsePoster(without([key])).ok).toBe(false);
    },
  );

  it('rejects NaN, Infinity and out-of-range coordinates', () => {
    const position = ['stops', 0, 'position'];
    const bad = [
      [Number.NaN, 52],
      [Number.POSITIVE_INFINITY, 52],
      [181, 52],
      [13, -91],
      [13],
      null,
    ];
    expect(acceptance(position, bad)).toEqual(bad.map((value) => [value, false]));
  });

  it('rejects colors that are not #rrggbb', () => {
    const bad = ['red', '#fff', '#12345g', 'url(javascript:alert(1))', '#1234567', '', null];
    expect(acceptance(['palette', 'ink'], bad)).toEqual(bad.map((value) => [value, false]));
  });

  it('rejects unsafe or empty route keys and stop keys', () => {
    const bad = ['', '.', '..', 'a/b', '../x', 'a b', 'a?b=c', 'a"b', 'a\nb', 'x'.repeat(201), 42];
    expect(acceptance(['routes', 0, 'id'], bad)).toEqual(bad.map((value) => [value, false]));
    expect(acceptance(['stops', 0, 'id'], bad)).toEqual(bad.map((value) => [value, false]));
  });

  it('rejects a network id that is not an operator Onestop id', () => {
    const bad = ['', 'bvg', 'r-u33dc1-m2', 'o-u33d-', 'o-aaaa-bvg', 'o-u33d-a/b'];
    expect(acceptance(['network', 'id'], bad)).toEqual(bad.map((value) => [value, false]));
  });

  it('rejects a Mapbox style id that could be a URL', () => {
    const bad = ['https://evil.example/style.json', '../../x/y', 'mapbox/light v11', 'mapbox'];
    expect(acceptance(['basemap', 'styleId'], bad)).toEqual(bad.map((value) => [value, false]));
  });

  it('rejects an unknown basemap kind or OpenFreeMap style', () => {
    expect(parsePoster(withValue(['basemap'], { kind: 'google', color: '#ffffff' })).ok).toBe(
      false,
    );
    const ofm = { kind: 'openfreemap', style: 'https://evil.example', fallbackColor: '#ffffff' };
    expect(parsePoster(withValue(['basemap'], ofm)).ok).toBe(false);
  });

  it('reads the swiss layout and the optional street-map tone and names', () => {
    expect(parsePoster(withValue(['layout', 'id'], 'swiss')).ok).toBe(true);
    expect(parsePoster(withValue(['layout', 'id'], 'bauhaus')).ok).toBe(false);
    const ofm = { kind: 'openfreemap', style: 'positron', fallbackColor: '#ffffff' };
    // Files written before the fields existed are still valid, and stay as they were.
    const old = parsePoster(withValue(['basemap'], ofm));
    expect(old.ok && old.value.basemap).toEqual(ofm);
    const set = parsePoster(withValue(['basemap'], { ...ofm, tone: 'faded', labels: 'none' }));
    expect(set.ok && set.value.basemap).toEqual({ ...ofm, tone: 'faded', labels: 'none' });
    const mapbox = { kind: 'mapbox', styleId: 'mapbox/light-v11', fallbackColor: '#ffffff' };
    expect(parsePoster(withValue(['basemap'], { ...mapbox, labels: 'all' })).ok).toBe(true);
    for (const bad of [
      { ...ofm, tone: 'sepia' },
      { ...ofm, labels: 'some' },
      { ...ofm, labels: null },
    ]) {
      expect(parsePoster(withValue(['basemap'], bad)).ok).toBe(false);
    }
  });

  it('rejects an uploaded sticker of a type we never accept (SVG)', () => {
    const mime = ['stickers', 1, 'source', 'mime'];
    expect(parsePoster(withValue(mime, 'image/svg+xml')).ok).toBe(false);
  });

  it('rejects a line with fewer than two points and a geometry with no lines', () => {
    const coordinates = ['routes', 0, 'geometry', 'coordinates'];
    expect(parsePoster(withValue(coordinates, [[[13.4, 52.5]]])).ok).toBe(false);
    expect(parsePoster(withValue(coordinates, [])).ok).toBe(false);
  });

  it('rejects the same route, stop or sticker twice', () => {
    const p = fullPoster();
    expect(parsePoster({ ...p, routes: [p.routes[0], p.routes[0]] }).ok).toBe(false);
    expect(parsePoster({ ...p, stops: [p.stops[0], p.stops[0]] }).ok).toBe(false);
    expect(parsePoster({ ...p, stickers: [p.stickers[0], p.stickers[0]] }).ok).toBe(false);
  });
});

describe('parsePoster: size caps', () => {
  it('rejects a title one character over the cap, accepts it at the cap', () => {
    const at = 'x'.repeat(POSTER_LIMITS.title);
    expect(parsePoster(withValue(['text', 'title'], at)).ok).toBe(true);
    expect(parsePoster(withValue(['text', 'title'], `${at}x`)).ok).toBe(false);
  });

  it('rejects too many routes, stops and stickers', () => {
    const p = fullPoster();
    const routes = Array.from({ length: POSTER_LIMITS.routes + 1 }, (_, i) => route(`${i}`));
    expect(parsePoster({ ...p, routes }).ok).toBe(false);
    const stops = Array.from({ length: POSTER_LIMITS.stops + 1 }, (_, i) => stop(`s${i}`));
    expect(parsePoster({ ...p, stops }).ok).toBe(false);
    const sticker = p.stickers[0];
    const stickers = Array.from({ length: POSTER_LIMITS.stickers + 1 }, (_, i) => ({
      ...sticker,
      id: `st-${i}`,
    }));
    expect(parsePoster({ ...p, stickers }).ok).toBe(false);
  });

  it('rejects more points in total than the cap, even when each line is within its own cap', () => {
    // 30 routes × 2 lines × 17,000 points = 1,020,000 > 1,000,000.
    const routes = Array.from({ length: POSTER_LIMITS.routes }, (_, i) => bigRoute(`${i}`, 17_000));
    expect(parsePoster({ ...fullPoster(), routes })).toEqual({
      ok: false,
      error: expect.stringContaining('points in total'),
    });
  });

  it('drops unknown fields instead of passing them on', () => {
    const result = parsePoster({ ...fullPoster(), extra: '<script>' });
    expect(result).toEqual({ ok: true, value: fullPoster() });
  });
});

describe('parsePoster: valid documents', () => {
  it('accepts a new poster from createPoster()', () => {
    const p = createPoster({ id: 'abc', now: NOW });
    expect(parsePoster(p)).toEqual({ ok: true, value: p });
    expect(p.createdAt).toBe('2026-12-08T12:00:00.000Z');
  });

  it('gives new posters the OpenFreeMap background, or plain when asked (tests)', () => {
    expect(createPoster().basemap).toEqual(DEFAULT_BASEMAP);
    expect(createPoster({ basemap: PLAIN_BASEMAP }).basemap).toEqual({
      kind: 'plain',
      color: '#e9e5dc',
    });
  });

  it('makes a new random id each time', () => {
    expect(createPoster().id).not.toBe(createPoster().id);
  });

  it('round-trips a full poster through JSON unchanged', () => {
    const p = fullPoster();
    expect(parsePoster(JSON.parse(JSON.stringify(p)))).toEqual({ ok: true, value: p });
  });

  it('is exactly what posterSchema accepts', () => {
    expect(posterSchema.safeParse(fullPoster()).success).toBe(true);
  });
});

describe('parsePosterFile', () => {
  it.each([
    ['null', null],
    ['an empty object', {}],
    ['a poster without the envelope', fullPoster()],
    ['no format marker', { poster: fullPoster(), assets: [] }],
    ['a wrong format marker', { format: 'other', poster: fullPoster(), assets: [] }],
  ])('rejects %s', (_, input) => {
    expect(parsePosterFile(input)).toEqual({ ok: false, error: 'Not a Transit Life poster file.' });
  });

  it('rejects an asset that is not base64', () => {
    const file = {
      format: 'transit-life-poster',
      poster: fullPoster(),
      assets: [{ id: 'asset-1', mime: 'image/png', base64: '<svg onload=alert(1)>' }],
    };
    expect(parsePosterFile(file).ok).toBe(false);
  });

  it('rejects a valid envelope around a broken poster, with the poster error', () => {
    expect(parsePosterFile({ format: 'transit-life-poster', poster: {}, assets: [] })).toEqual({
      ok: false,
      error: expect.stringMatching(/^Not a poster/),
    });
  });

  it('accepts a complete file', () => {
    const file = {
      format: 'transit-life-poster',
      poster: fullPoster(),
      assets: [{ id: 'asset-1', mime: 'image/png', base64: 'iVBORw0KGgo=' }],
    };
    expect(parsePosterFile(file)).toEqual({ ok: true, value: file });
  });
});
