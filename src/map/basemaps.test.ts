import { describe, expect, it } from 'vitest';
import { basemapSchema } from '@/domain/poster';
import {
  basemapAttribution,
  basemapBackground,
  basemapLabels,
  basemapChoices,
  basemapTone,
  OPENFREEMAP_INFO,
  openFreeMapStyleUrl,
} from './basemaps';
import { isDark } from './color';

/** True when the choices for a test token in `status` include Mapbox styles. */
const mapbox = (status: Parameters<typeof basemapChoices>[1]) =>
  basemapChoices('pk.test', status).some((c) => c.basemap.kind === 'mapbox');

describe('basemapChoices', () => {
  it('offers plain colors and two to four curated street styles without a token', () => {
    const choices = basemapChoices(null);
    expect(choices.some((c) => c.basemap.kind === 'mapbox')).toBe(false);
    const streets = choices.filter((c) => c.basemap.kind === 'openfreemap');
    expect(streets.length).toBeGreaterThanOrEqual(2);
    expect(streets.length).toBeLessThanOrEqual(4);
    expect(choices.some((c) => c.basemap.kind === 'plain')).toBe(true);
  });

  it('adds Mapbox styles only with a token Mapbox accepted', () => {
    expect(mapbox({ state: 'valid' })).toBe(true);
    expect(mapbox({ state: 'checking' })).toBe(false);
    expect(mapbox({ state: 'rejected', reason: 'revoked' })).toBe(false);
    expect(mapbox({ state: 'unreachable', reason: 'offline' })).toBe(false);
    // Unchecked: nothing yet.
    expect(basemapChoices('pk.unchecked').some((c) => c.basemap.kind === 'mapbox')).toBe(false);
  });

  it('offers only documents the schema accepts, with unique labels', () => {
    const choices = basemapChoices('pk.test', { state: 'valid' });
    for (const choice of choices)
      expect(basemapSchema.safeParse(choice.basemap).success).toBe(true);
    expect(new Set(choices.map((c) => c.label)).size).toBe(choices.length);
  });
});

describe('basemap facts', () => {
  it('builds keyless OpenFreeMap style URLs', () => {
    expect(openFreeMapStyleUrl('positron')).toBe('https://tiles.openfreemap.org/styles/positron');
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
    expect(basemapBackground({ ...liberty, tone: 'natural' }, '#f4f1ea')).toBe('#f8f4f0');
  });

  it("shows few of the map's own names unless the document says otherwise", () => {
    const positron = { kind: 'openfreemap', style: 'positron', fallbackColor: '#ffffff' } as const;
    expect(basemapLabels(positron)).toBe('minimal');
    expect(basemapLabels({ ...positron, labels: 'all' })).toBe('all');
    expect(basemapLabels({ ...positron, labels: 'none' })).toBe('none');
    expect(basemapLabels({ kind: 'plain', color: '#ffffff' })).toBe('none');
  });

  it('knows the color behind the routes', () => {
    expect(basemapBackground({ kind: 'plain', color: '#123456' }, '#ffffff')).toBe('#123456');
    expect(
      isDark(
        basemapBackground(
          { kind: 'openfreemap', style: 'dark', fallbackColor: '#000000' },
          '#ffffff',
        ),
      ),
    ).toBe(true);
    expect(
      isDark(
        basemapBackground(
          { kind: 'openfreemap', style: 'bright', fallbackColor: '#000000' },
          '#f4f1ea',
        ),
      ),
    ).toBe(false);
    expect(
      basemapBackground(
        { kind: 'mapbox', styleId: 'mapbox/dark-v11', fallbackColor: '#111111' },
        '#fff',
      ),
    ).toBe('#111111');
  });

  it('credits the map data for tiled backgrounds only', () => {
    expect(basemapAttribution({ kind: 'plain', color: '#ffffff' })).toBeNull();
    expect(
      basemapAttribution({ kind: 'openfreemap', style: 'positron', fallbackColor: '#fff' }),
    ).toMatch(/OpenStreetMap/);
    expect(
      basemapAttribution({ kind: 'mapbox', styleId: 'mapbox/light-v11', fallbackColor: '#fff' }),
    ).toMatch(/Mapbox/);
  });

  it('has a background for every OpenFreeMap style', () => {
    for (const info of Object.values(OPENFREEMAP_INFO))
      expect(info.background).toMatch(/^#[0-9a-f]{6}$/);
  });
});
