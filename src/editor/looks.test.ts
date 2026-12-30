import { describe, expect, it } from 'vitest';
import { FONT_IDS } from '@/domain/fonts';
import { BASEMAP_STYLES, parsePoster } from '@/domain/poster';
import {
  addNetwork,
  addRoute,
  applyLook,
  applyRouteColors,
  currentLook,
  setFonts,
  setPalette,
} from './actions';
import { LOOKS, lookPalette } from './looks';
import {
  fixturePosterRoute,
  fixturePosterStops,
  SAMPLE_NETWORK,
  testPoster,
} from './testing/fixtures';

describe('LOOKS', () => {
  it('names palettes, maps and fonts that exist, with unique ids and labels', () => {
    for (const look of LOOKS) {
      expect(() => lookPalette(look)).not.toThrow();
      expect(['plain', ...BASEMAP_STYLES]).toContain(look.map);
      expect(FONT_IDS).toContain(look.fonts.title);
      expect(FONT_IDS).toContain(look.fonts.body);
    }
    expect(new Set(LOOKS.map((l) => l.id)).size).toBe(LOOKS.length);
    expect(new Set(LOOKS.map((l) => l.label)).size).toBe(LOOKS.length);
  });

  it('can each be told apart: no two looks match the same poster', () => {
    for (const look of LOOKS) expect(currentLook(applyLook(testPoster(), look))?.id).toBe(look.id);
  });
});

describe('applyLook', () => {
  const night = LOOKS.find((l) => l.id === 'night');
  const linesOnly = LOOKS.find((l) => l.id === 'lines-only');
  if (!night || !linesOnly) throw new Error('missing looks');

  it('sets the palette, the map and the fonts, and gives a valid poster', () => {
    const next = applyLook(testPoster(), night);
    expect(next.palette).toEqual(lookPalette(night).palette);
    expect(next.basemap).toMatchObject({ kind: 'openfreemap', style: 'noir' });
    expect(next.fonts).toEqual(night.fonts);
    // The look's fonts count as the user's: a layout change keeps them.
    expect(next.fontsChosenByUser).toBe(true);
    expect(parsePoster(next).ok).toBe(true);
  });

  it("keeps the lines' colors and the place-name setting", () => {
    let withLines = addNetwork(testPoster(), SAMPLE_NETWORK);
    for (const i of [0, 1])
      withLines = addRoute(withLines, fixturePosterRoute(i), fixturePosterStops(i));
    const base = applyRouteColors(withLines, ['#123456']);
    const poster = {
      ...base,
      basemap: { kind: 'openfreemap', style: 'positron', fallbackColor: '#ffffff', labels: 'all' },
    } as const;
    expect(poster.routes.length).toBeGreaterThan(0);
    const next = applyLook(poster, night);
    expect(next.routes).toEqual(poster.routes);
    expect(next.basemap).toMatchObject({ style: 'noir', labels: 'all' });
  });

  it("gives the lines-only look a plain background in the paper's color", () => {
    const next = applyLook(testPoster(), linesOnly);
    expect(next.basemap).toEqual({ kind: 'plain', color: lookPalette(linesOnly).palette.paper });
  });
});

describe('currentLook', () => {
  const garden = LOOKS.find((l) => l.id === 'garden');
  if (!garden) throw new Error('missing look');

  it('is null once any part of the look changes', () => {
    const poster = applyLook(testPoster(), garden);
    expect(currentLook(poster)?.id).toBe('garden');
    expect(currentLook(setPalette(poster, { accent: '#ff0000' }))).toBeNull();
    expect(currentLook(setFonts(poster, { title: 'oswald' }))).toBeNull();
    expect(currentLook({ ...poster, basemap: { kind: 'plain', color: '#ffffff' } })).toBeNull();
  });
});
