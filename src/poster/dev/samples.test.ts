import { describe, expect, it } from 'vitest';
import { RENDER_LAYOUT_IDS } from '../layouts';
import { parsePreviewParams } from './params';
import { SAMPLE_IDS, samplePoster, withRoutes } from './samples';
import { showcase } from './showcases';

describe('sample posters', () => {
  it.each(SAMPLE_IDS.map((id) => [id]))('%s is a valid poster with routes and stops', (id) => {
    const poster = samplePoster(id);
    expect(poster.routes.length).toBe(8);
    expect(poster.stops.length).toBeGreaterThan(50);
    // The fixtures are version 1 files: parsePoster moves them through every step.
    expect(poster.networks).toHaveLength(1);
    expect(poster.networks[0]?.attribution).toBeTruthy();
    expect(poster.routes.every((r) => r.networkId === poster.networks[0]?.id)).toBe(true);
  });

  it('keeps only the chosen routes and their stops', () => {
    const one = withRoutes(samplePoster('berlin-ubahn'), ['r-u336-u2']);
    expect(one.routes.map((r) => r.id)).toEqual(['r-u336-u2']);
    expect(one.stops.every((s) => s.routeIds.length === 1 && s.routeIds[0] === 'r-u336-u2')).toBe(
      true,
    );
  });

  it.each(RENDER_LAYOUT_IDS.map((id) => [id]))(
    'the %s showcase has routes and a fitted view',
    (id) => {
      const { poster } = showcase(id);
      expect(poster.routes.length).toBeGreaterThan(0);
      expect(poster.view.zoom).toBeGreaterThan(8);
      expect(poster.view.zoom).toBeLessThan(16);
    },
  );
});

describe('parsePreviewParams', () => {
  it('accepts only listed values', () => {
    expect(
      parsePreviewParams({ layout: 'swiss', paper: 'A0', basemap: 'dark', shot: '1' }),
    ).toMatchObject({
      layout: 'swiss',
      paper: 'A0',
      basemap: 'dark',
      shot: true,
      interactive: true,
    });
    expect(
      parsePreviewParams({
        layout: '<script>',
        sample: '../etc',
        paper: 'A9',
        orientation: ['sideways'],
      }),
    ).toMatchObject({ layout: null, sample: null, paper: null, orientation: null });
    expect(parsePreviewParams({ interactive: '0' }).interactive).toBe(false);
    expect(parsePreviewParams({ labels: 'all', sticker: '1', zoom: '1.5' })).toMatchObject({
      labels: 'all',
      sticker: true,
      zoom: 1.5,
    });
    for (const zoom of ['9', '1e3', 'NaN', '-5', '0x2'])
      expect(parsePreviewParams({ zoom }).zoom).toBe(0);
    expect(parsePreviewParams({ labels: 'some' }).labels).toBe(null);
  });
});
