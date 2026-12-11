import { describe, expect, it } from 'vitest';
import { tinyPoster } from '@/poster/test-poster';
import { layerStops } from './layers';

describe('layerStops', () => {
  it('leaves hidden stops out, and resolves the others’ dots to pixels', () => {
    const poster = tinyPoster();
    const [first, ...rest] = poster.stops;
    if (!first) throw new Error('no stops');
    const stops = [{ ...first, visible: false }, ...rest];
    const out = layerStops(stops, poster.style, poster.palette, 2);
    expect(out.map((s) => s.id)).toEqual(rest.map((s) => s.id));
    expect(out[0]?.dot?.size).toBe((rest[0]?.dot ?? poster.style.dot).size * 2);
    expect(layerStops(poster.stops, poster.style, poster.palette, 1)).toHaveLength(
      poster.stops.length,
    );
  });
});
