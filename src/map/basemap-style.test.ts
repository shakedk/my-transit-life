import { describe, expect, it } from 'vitest';
import {
  isClutter,
  isExpressionFilter,
  posterizeStyle,
  styleBackground,
  type StyleJson,
} from './basemap-style';
import { parseColor } from './color';

const STYLE: StyleJson = {
  version: 8,
  sources: {},
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
    {
      id: 'water',
      type: 'fill',
      'source-layer': 'water',
      paint: { 'fill-color': 'rgb(158,189,255)' },
    },
    {
      id: 'road_motorway',
      type: 'line',
      'source-layer': 'transportation',
      paint: {
        'line-color': ['interpolate', ['linear'], ['zoom'], 5, 'hsl(26,87%,62%)', 6, '#fc8'],
        'line-width': 2,
      },
    },
    { id: 'natural_earth', type: 'raster', paint: {} },
    { id: 'building-3d', type: 'fill-extrusion', 'source-layer': 'building', paint: {} },
    { id: 'poi_r20', type: 'symbol', 'source-layer': 'poi', paint: { 'text-color': '#666' } },
    { id: 'highway-shield-non-us', type: 'symbol', 'source-layer': 'transportation_name' },
    { id: 'road_one_way_arrow', type: 'symbol', 'source-layer': 'transportation' },
    { id: 'highway-name-major', type: 'symbol', 'source-layer': 'transportation_name' },
    { id: 'label_city', type: 'symbol', 'source-layer': 'place', paint: { 'text-color': '#000' } },
    { id: 'water_name', type: 'symbol', 'source-layer': 'water_name', paint: {} },
  ],
};

const ids = (style: StyleJson): string[] => style.layers.map((l) => l.id);
const saturation = (color: string): number => {
  const c = parseColor(color);
  if (!c) return Number.NaN;
  return Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
};

describe('posterizeStyle', () => {
  it('drops clutter and keeps place and water names', () => {
    const out = posterizeStyle(STYLE, { tone: 'natural', labels: 'all', paper: '#ffffff' });
    expect(ids(out)).toEqual([
      'background',
      'water',
      'road_motorway',
      'natural_earth',
      'label_city',
      'water_name',
    ]);
  });

  it('keeps only district and water names with labels: minimal, in quiet small capitals', () => {
    const out = posterizeStyle(STYLE, { tone: 'natural', labels: 'minimal', paper: '#ffffff' });
    expect(ids(out)).toEqual([
      'background',
      'water',
      'road_motorway',
      'natural_earth',
      'label_city',
      'water_name',
    ]);
    const city = out.layers.find((l) => l.id === 'label_city');
    // The place layer keeps its own filter and only shows suburbs.
    expect(city?.['filter']).toEqual(['==', ['get', 'class'], 'suburb']);
    expect(city?.layout?.['text-transform']).toBe('uppercase');
    expect(city?.paint?.['text-opacity']).toBeLessThan(0.85);
    const water = out.layers.find((l) => l.id === 'water_name');
    expect(water?.['filter']).toBeUndefined();
  });

  it('combines the minimal filter with an expression filter, and drops legacy ones', () => {
    const style: StyleJson = {
      layers: [
        {
          id: 'label_town',
          type: 'symbol',
          'source-layer': 'place',
          filter: ['==', ['get', 'class'], 'town'],
        },
        { id: 'label_old', type: 'symbol', 'source-layer': 'place', filter: ['==', 'class', 'x'] },
      ],
    };
    const out = posterizeStyle(style, { tone: 'muted', labels: 'minimal', paper: '#ffffff' });
    expect(ids(out)).toEqual(['label_town']);
    expect(out.layers[0]?.['filter']).toEqual([
      'all',
      ['==', ['get', 'class'], 'town'],
      ['==', ['get', 'class'], 'suburb'],
    ]);
  });

  it('tells expression filters from legacy ones', () => {
    expect(isExpressionFilter(undefined)).toBe(true);
    expect(isExpressionFilter(['all', ['==', ['get', 'a'], 1], ['has', 'b']])).toBe(false);
    expect(isExpressionFilter(['all', ['==', ['get', 'a'], 1], ['>', ['get', 'r'], 2]])).toBe(true);
    expect(isExpressionFilter(['match', ['get', 'class'], ['city'], false, true])).toBe(true);
    expect(isExpressionFilter('nope')).toBe(false);
  });

  it('drops every label with labels: none', () => {
    const out = posterizeStyle(STYLE, { tone: 'natural', labels: 'none', paper: '#ffffff' });
    expect(out.layers.some((l) => l.type === 'symbol')).toBe(false);
  });

  it('keeps colors as they are in the natural tone, and the input untouched', () => {
    const out = posterizeStyle(STYLE, { tone: 'natural', labels: 'all', paper: '#ffffff' });
    expect(out.layers[1]?.paint).toEqual({ 'fill-color': 'rgb(158,189,255)' });
    expect(STYLE.layers).toHaveLength(11);
  });

  it('mutes colors, inside expressions too, and leaves other paint alone', () => {
    const out = posterizeStyle(STYLE, { tone: 'muted', labels: 'all', paper: '#ffffff' });
    const water = out.layers.find((l) => l.id === 'water')?.paint?.['fill-color'];
    expect(typeof water).toBe('string');
    expect(saturation(String(water))).toBeLessThan(saturation('rgb(158,189,255)'));
    const road = out.layers.find((l) => l.id === 'road_motorway')?.paint;
    expect(road?.['line-width']).toBe(2);
    const expr = road?.['line-color'];
    expect(Array.isArray(expr) && expr[0]).toBe('interpolate');
    expect(Array.isArray(expr) && saturation(String(expr[6]))).toBeLessThan(saturation('#fc8'));
  });

  it('fades toward the paper and tones down rasters and map labels', () => {
    const out = posterizeStyle(STYLE, { tone: 'faded', labels: 'all', paper: '#f4f1ea' });
    const bg = parseColor(String(out.layers[0]?.paint?.['background-color']));
    expect(bg && saturation(`rgb(${bg.r},${bg.g},${bg.b})`)).toBeLessThan(12);
    expect(out.layers.find((l) => l.id === 'natural_earth')?.paint?.['raster-saturation']).toBe(-1);
    expect(out.layers.find((l) => l.id === 'label_city')?.paint?.['text-opacity']).toBe(0.5);
  });
});

describe('isClutter and styleBackground', () => {
  it('flags 3D buildings and shields whatever their source', () => {
    expect(isClutter({ id: 'x', type: 'fill-extrusion' }, 'all')).toBe(true);
    expect(
      isClutter({ id: 'road_shield_us', type: 'symbol', 'source-layer': 'other' }, 'all'),
    ).toBe(true);
    expect(isClutter({ id: 'park', type: 'fill' }, 'none')).toBe(false);
  });

  it('reads the background color, or null', () => {
    expect(styleBackground(STYLE)).toBe('#f8f4f0');
    expect(styleBackground({ layers: [] })).toBeNull();
    expect(
      styleBackground({
        layers: [{ id: 'b', type: 'background', paint: { 'background-color': ['get', 'x'] } }],
      }),
    ).toBeNull();
  });
});
