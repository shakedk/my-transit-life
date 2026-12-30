import { describe, expect, it } from 'vitest';
import { basemapSchema } from '@/domain/poster';
import {
  basemapAttribution,
  basemapBackground,
  basemapLabels,
  basemapChoices,
  basemapTone,
  basemapStyleKey,
  basemapStyleSource,
  OPENFREEMAP_INFO,
  tiledBasemap,
} from './basemaps';
import { isDark } from './color';

const PAPER = { paper: '#f4f1ea', ink: '#1d1d1b', accent: '#1d1d1b' };
const WHITE = { paper: '#ffffff', ink: '#1d1d1b', accent: '#1d1d1b' };

describe('basemapChoices', () => {
  it('offers plain colors, our six styles first, then curated OpenFreeMap styles', () => {
    const choices = basemapChoices();
    const streets = choices.flatMap((c) => (c.basemap.kind === 'openfreemap' ? [c.basemap] : []));
    expect(streets.slice(0, 6).map((b) => b.style)).toEqual([
      'tinted',
      'water',
      'ink',
      'atlas',
      'blueprint',
      'noir',
    ]);
    expect(streets.length).toBeGreaterThan(6);
    expect(choices.some((c) => c.basemap.kind === 'plain')).toBe(true);
  });

  it("gives the palette's styles the paper as their fallback color", () => {
    const palette = { paper: '#123a63', ink: '#eaf2fb', accent: '#9cc9f5' };
    const tinted = basemapChoices(palette).find(
      (c) => c.basemap.kind === 'openfreemap' && c.basemap.style === 'tinted',
    );
    expect(tinted?.basemap).toEqual({
      kind: 'openfreemap',
      style: 'tinted',
      fallbackColor: '#123a63',
    });
  });

  it('offers only documents the schema accepts, with unique labels', () => {
    const choices = basemapChoices();
    for (const choice of choices)
      expect(basemapSchema.safeParse(choice.basemap).success).toBe(true);
    expect(new Set(choices.map((c) => c.label)).size).toBe(choices.length);
  });
});

describe('basemap facts', () => {
  it('loads OpenFreeMap styles by keyless URL and builds ours as JSON', () => {
    const positron = basemapStyleSource(tiledBasemap('positron'), PAPER);
    expect(positron.style).toBe('https://tiles.openfreemap.org/styles/positron');
    const ink = basemapStyleSource(tiledBasemap('ink'), PAPER).style;
    expect(typeof ink).toBe('object');
    expect(typeof ink === 'object' && ink.layers[0]?.id).toBe('background');
  });

  it("posterizes either style with the document's names setting", () => {
    const source = basemapStyleSource({ ...tiledBasemap('ink'), labels: 'none' }, PAPER);
    const style = source.style;
    if (typeof style === 'string') throw new Error('expected style JSON');
    expect(source.transform(style).layers.some((l) => l.type === 'symbol')).toBe(false);
  });

  it('draws our styles in their own colors unless the document sets a tone', () => {
    expect(basemapTone(tiledBasemap('atlas'))).toBe('natural');
    expect(basemapTone({ ...tiledBasemap('atlas'), tone: 'faded' })).toBe('faded');
  });

  it('gives each style its tone', () => {
    expect(basemapTone({ kind: 'openfreemap', style: 'liberty', fallbackColor: '#ffffff' })).toBe(
      'muted',
    );
    expect(basemapTone({ kind: 'plain', color: '#ffffff' })).toBe('natural');
  });

  it("lets the document's tone override the style's", () => {
    const liberty = { kind: 'openfreemap', style: 'liberty', fallbackColor: '#ffffff' } as const;
    expect(basemapTone({ ...liberty, tone: 'natural' })).toBe('natural');
    expect(basemapTone({ ...liberty, tone: 'faded' })).toBe('faded');
    // A faded map sits close to the paper; a natural one keeps the style's own background.
    expect(basemapBackground({ ...liberty, tone: 'natural' }, PAPER)).toBe('#f8f4f0');
  });

  it("shows few of the map's own names unless the document says otherwise", () => {
    const positron = { kind: 'openfreemap', style: 'positron', fallbackColor: '#ffffff' } as const;
    expect(basemapLabels(positron)).toBe('minimal');
    expect(basemapLabels({ ...positron, labels: 'all' })).toBe('all');
    expect(basemapLabels({ ...positron, labels: 'none' })).toBe('none');
    expect(basemapLabels({ kind: 'plain', color: '#ffffff' })).toBe('none');
  });

  it('knows the color behind the routes', () => {
    expect(basemapBackground({ kind: 'plain', color: '#123456' }, WHITE)).toBe('#123456');
    expect(
      isDark(
        basemapBackground({ kind: 'openfreemap', style: 'dark', fallbackColor: '#000000' }, WHITE),
      ),
    ).toBe(true);
    expect(
      isDark(
        basemapBackground(
          { kind: 'openfreemap', style: 'bright', fallbackColor: '#000000' },
          PAPER,
        ),
      ),
    ).toBe(false);
  });

  it("puts our styles' land behind the routes", () => {
    expect(isDark(basemapBackground(tiledBasemap('noir'), PAPER))).toBe(true);
    expect(isDark(basemapBackground(tiledBasemap('blueprint'), PAPER))).toBe(true);
    expect(basemapBackground(tiledBasemap('tinted'), WHITE)).toBe('#ffffff');
  });

  it('builds the street map again only when what it draws changes', () => {
    const night = { paper: '#15171c', ink: '#f3efe6', accent: '#e7b04b' };
    expect(basemapStyleKey({ kind: 'plain', color: '#ffffff' }, PAPER)).toBeNull();
    // Fixed colors: a new palette keeps the map.
    expect(basemapStyleKey(tiledBasemap('noir'), PAPER)).toBe(
      basemapStyleKey(tiledBasemap('noir'), night),
    );
    // The palette's styles, and a faded tone, draw with the palette.
    expect(basemapStyleKey(tiledBasemap('tinted'), PAPER)).not.toBe(
      basemapStyleKey(tiledBasemap('tinted'), night),
    );
    const faded = { ...tiledBasemap('positron'), tone: 'faded' } as const;
    expect(basemapStyleKey(faded, PAPER)).not.toBe(basemapStyleKey(faded, night));
    // Another names setting is another map.
    expect(basemapStyleKey(tiledBasemap('ink'), PAPER)).not.toBe(
      basemapStyleKey({ ...tiledBasemap('ink'), labels: 'all' }, PAPER),
    );
  });

  it('credits the map data for tiled backgrounds only', () => {
    expect(basemapAttribution({ kind: 'plain', color: '#ffffff' })).toBeNull();
    expect(
      basemapAttribution({ kind: 'openfreemap', style: 'positron', fallbackColor: '#fff' }),
    ).toMatch(/OpenStreetMap/);
    expect(basemapAttribution(tiledBasemap('water'))).toMatch(/OpenMapTiles.*OpenStreetMap/);
  });

  it('has a background for every OpenFreeMap style', () => {
    for (const info of Object.values(OPENFREEMAP_INFO))
      expect(info.background).toMatch(/^#[0-9a-f]{6}$/);
  });
});
