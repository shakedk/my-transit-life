import { describe, expect, it } from 'vitest';
import { DESIGNED_STYLES } from '@/domain/poster';
import { posterizeStyle } from './basemap-style';
import { contrast, parseColor } from './color';
import { DESIGNED_INFO, designedColors, designedStyle, followsPalette } from './designed-styles';

const PAPER = { paper: '#f4f1ea', ink: '#1d1d1b', accent: '#1d1d1b' };
const BLUEPRINT = { paper: '#123a63', ink: '#eaf2fb', accent: '#9cc9f5' };

describe('designedStyle', () => {
  it.each(DESIGNED_STYLES)('%s is a keyless OpenFreeMap vector style with no sprite', (name) => {
    const style = designedStyle(name, PAPER);
    expect(style['version']).toBe(8);
    expect(style['sources']).toEqual({
      openmaptiles: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
    });
    expect(style['glyphs']).toBe('https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf');
    expect(style['sprite']).toBeUndefined();
    expect(style.layers[0]).toMatchObject({ id: 'background', type: 'background' });
    const ids = style.layers.map((l) => l.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each(DESIGNED_STYLES)('%s paints only with valid colors and no icons', (name) => {
    const layers = designedStyle(name, BLUEPRINT).layers;
    const colors = layers.flatMap((layer) =>
      Object.entries(layer.paint ?? {}).flatMap(([key, value]) =>
        key.endsWith('-color') ? [String(value)] : [],
      ),
    );
    expect(colors.length).toBeGreaterThan(3);
    expect(colors.filter((c) => parseColor(c) === null)).toEqual([]);
    expect(layers.filter((layer) => layer.layout?.['icon-image'] !== undefined)).toEqual([]);
  });

  it('draws streets except in the land-and-water style', () => {
    const roads = (name: (typeof DESIGNED_STYLES)[number]) =>
      designedStyle(name, PAPER).layers.filter((l) => l['source-layer'] === 'transportation');
    expect(roads('ink').length).toBeGreaterThan(2);
    expect(roads('water')).toEqual([]);
    expect(designedStyle('water', PAPER).layers.some((l) => l['source-layer'] === 'building')).toBe(
      false,
    );
  });

  it('leaves tunnels out: they run under the city', () => {
    for (const layer of designedStyle('atlas', PAPER).layers) {
      if (layer['source-layer'] !== 'transportation') continue;
      expect(JSON.stringify(layer['filter'])).toContain('"tunnel"');
    }
  });

  it('keeps districts and water names on a "few names" poster, and none on "none"', () => {
    const style = designedStyle('ink', PAPER);
    const few = posterizeStyle(style, { tone: 'natural', labels: 'minimal', paper: PAPER.paper });
    const symbols = few.layers.filter((l) => l.type === 'symbol').map((l) => l.id);
    expect(symbols).toContain('water-name');
    expect(symbols).toContain('place-district');
    const none = posterizeStyle(style, { tone: 'natural', labels: 'none', paper: PAPER.paper });
    expect(none.layers.some((l) => l.type === 'symbol')).toBe(false);
  });
});

describe('designedColors', () => {
  it('takes the palette styles from the poster: land is the paper', () => {
    expect(designedColors('tinted', BLUEPRINT).land).toBe('#123a63');
    expect(designedColors('water', BLUEPRINT).land).toBe('#123a63');
    expect(followsPalette('tinted')).toBe(true);
    expect(followsPalette('noir')).toBe(false);
  });

  it('keeps fixed colors for the other styles', () => {
    expect(designedColors('noir', PAPER)).toEqual(designedColors('noir', BLUEPRINT));
  });

  it('tints the water blue when the accent is the ink (it would read as a road)', () => {
    const water = parseColor(designedColors('tinted', PAPER).water);
    expect(water && water.b > water.r).toBe(true);
  });

  it.each(DESIGNED_STYLES)('%s keeps its names readable on its land', (name) => {
    for (const palette of [PAPER, BLUEPRINT]) {
      const c = designedColors(name, palette);
      const text = parseColor(c.text);
      const land = parseColor(c.land);
      expect(text && land && contrast(text, land)).toBeGreaterThanOrEqual(3);
    }
  });

  it('has a unique label for each style', () => {
    const labels = DESIGNED_STYLES.map((s) => DESIGNED_INFO[s].label);
    expect(new Set(labels).size).toBe(labels.length);
  });
});
