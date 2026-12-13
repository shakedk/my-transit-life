import { describe, expect, it } from 'vitest';
import { ORIENTATIONS, PAPER_SIZES, posterUnits } from '@/domain/paper';
import { FONT_IDS, FONTS } from '@/domain/fonts';
import { createPoster, LAYOUT_IDS } from '@/domain/poster';
import { HEBREW_FONT_FAMILY, HEBREW_SERIF_FONT_FAMILY } from '@/text/fonts';
import { computeFrame, legendEntries, overlaps, resolveBox, snapWeight } from './compute-frame';
import type { FrameItem, Rect } from './layout-spec';
import { layoutFonts, LAYOUTS, layoutSpec, layoutSpecFor, RENDER_LAYOUT_IDS } from './layouts';
import { tinyPoster } from './test-poster';

const SIZE = { width: 1000, height: 1414 };
const options = { mapBackground: '#e9e5dc', mapAttribution: null };

describe('resolveBox', () => {
  it('anchors to any two edges', () => {
    expect(resolveBox({ left: 10, right: 20, top: 30, bottom: 40 }, SIZE)).toEqual({
      x: 10,
      y: 30,
      width: 970,
      height: 1344,
    });
    expect(resolveBox({ right: 50, width: 200, bottom: 60, height: 20 }, SIZE)).toEqual({
      x: 750,
      y: 1334,
      width: 200,
      height: 20,
    });
  });

  it('centers a box with no edge and never goes negative', () => {
    expect(resolveBox({ width: 100, height: 100 }, SIZE)).toEqual({
      x: 450,
      y: 657,
      width: 100,
      height: 100,
    });
    expect(resolveBox({ left: 600, right: 600 }, SIZE).width).toBe(0);
  });
});

const inside = (r: Rect, w: number, h: number): boolean =>
  r.x >= -0.01 && r.y >= -0.01 && r.x + r.width <= w + 0.01 && r.y + r.height <= h + 0.01;
const texts = (items: FrameItem[]): FrameItem[] => items.filter((i) => i.kind !== 'rect');

describe('layout specs', () => {
  it('cover every schema layout, plus swiss', () => {
    for (const id of LAYOUT_IDS) expect(layoutSpec(id).id).toBe(id);
    expect(RENDER_LAYOUT_IDS).toContain('swiss');
    expect(RENDER_LAYOUT_IDS.length).toBeGreaterThanOrEqual(4);
    expect(layoutSpecFor('no-such-layout')).toBe(LAYOUTS.classic);
  });

  it('declare their own open fonts: Bebas Neue and Inter, Archivo for Swiss, a serif framed', () => {
    for (const id of LAYOUT_IDS) {
      const fonts = layoutFonts(id);
      expect(FONT_IDS).toContain(fonts.title);
      expect(FONT_IDS).toContain(fonts.body);
    }
    expect(layoutFonts('classic')).toEqual({ title: 'bebas-neue', body: 'inter' });
    expect(layoutFonts('full-bleed')).toEqual({ title: 'bebas-neue', body: 'inter' });
    expect(layoutFonts('swiss').title).toBe('archivo');
    expect(FONTS[layoutFonts('framed').title].family).toMatch(/serif$/);
    expect(FONTS[layoutFonts('framed').title].family).not.toMatch(/sans-serif$/);
    // A new poster (classic) starts with its layout's fonts.
    expect(createPoster().fonts).toEqual(layoutFonts(createPoster().layout.id));
  });

  for (const id of RENDER_LAYOUT_IDS) {
    for (const orientation of ORIENTATIONS) {
      it(`${id} ${orientation}: every box is on the paper and no two text boxes overlap`, () => {
        for (const paper of PAPER_SIZES) {
          const poster = tinyPoster({ layout: { id: 'classic', paper, orientation } });
          const frame = computeFrame(poster, {
            ...options,
            mapAttribution: 'Map: test',
            layoutId: id,
          });
          const { width, height } = posterUnits(paper, orientation);
          expect(frame.width).toBe(width);
          expect(frame.height).toBeCloseTo(height);
          expect(frame.map.rect.width).toBeGreaterThan(width * 0.5);
          expect(frame.map.rect.height).toBeGreaterThan(height * 0.4);
          const all = [...frame.under, ...frame.over];
          const outside = all.filter((item) => !inside(item.rect, width, height)).map((i) => i.id);
          expect(outside).toEqual([]);
          const slots = texts(all);
          const clashes = slots.flatMap((a, i) =>
            slots
              .slice(i + 1)
              .filter((b) => overlaps(a.rect, b.rect))
              .map((b) => `${a.id} / ${b.id}`),
          );
          expect(clashes).toEqual([]);
        }
      });
    }
  }
});

describe('computeFrame', () => {
  it('fills the slots from the poster and leaves out empty ones', () => {
    const frame = computeFrame(tinyPoster({ text: { title: 'Hello', subtitle: '' } }), options);
    const ids = [...frame.under, ...frame.over].map((i) => i.id);
    expect(ids).toContain('title');
    expect(ids).not.toContain('subtitle');
    expect(ids).toContain('legend');
    expect(ids).toContain('footer');
    const footer = [...frame.under, ...frame.over].find((i) => i.id === 'footer');
    expect(footer?.kind === 'text' && footer.text).toBe('transitlife.co');
  });

  it("falls back to Noto Serif Hebrew under framed's serif title, Noto Sans Hebrew elsewhere", () => {
    const poster = tinyPoster({
      layout: { id: 'framed', paper: 'A3', orientation: 'portrait' },
      fonts: layoutFonts('framed'),
      text: { title: 'קווי דן', subtitle: 'תל אביב-יפו' },
    });
    /** The font stack of a text slot. */
    const family = (p: typeof poster, id: string) => {
      const frame = computeFrame(p, options);
      const item = [...frame.under, ...frame.over].find((i) => i.id === id);
      return item && 'style' in item ? item.style.family : null;
    };
    expect(family(poster, 'title')).toBe(
      `'Playfair Display Variable', ${HEBREW_SERIF_FONT_FAMILY}, Georgia, 'Times New Roman', serif`,
    );
    expect(family(poster, 'subtitle')).toContain(HEBREW_FONT_FAMILY);
    // Any serif role: a serif body (the user's pick) gets it too, a sans title does not.
    const swapped = { ...poster, fonts: { title: 'inter', body: 'playfair-display' } } as const;
    expect(family(swapped, 'subtitle')).toContain(HEBREW_SERIF_FONT_FAMILY);
    expect(family(swapped, 'title')).toContain(HEBREW_FONT_FAMILY);
  });

  it('shows a placeholder title on screen only', () => {
    const empty = tinyPoster({ text: { title: '', subtitle: '' } });
    expect([...computeFrame(empty, options).under].some((i) => i.id === 'title')).toBe(false);
    const title = computeFrame(empty, { ...options, placeholders: true }).under.find(
      (i) => i.id === 'title',
    );
    expect(title?.kind === 'text' && title.placeholder).toBe(true);
  });

  it('puts text that sits on the map over it (full-bleed card)', () => {
    const frame = computeFrame(tinyPoster(), { ...options, layoutId: 'full-bleed' });
    expect(frame.over.some((i) => i.id === 'title')).toBe(true);
    const classic = computeFrame(tinyPoster(), options);
    expect(classic.under.some((i) => i.id === 'title')).toBe(true);
  });

  it('gives the swiss badge the route color and readable text', () => {
    const one = tinyPoster({ routes: tinyPoster().routes.slice(0, 1) });
    const frame = computeFrame(one, { ...options, layoutId: 'swiss' });
    const badge = [...frame.under, ...frame.over].find((i) => i.kind === 'badge');
    expect(badge?.kind === 'badge' && badge.fill).toBe('#d7263d');
    expect(badge?.kind === 'badge' && badge.style.color).toBe('#ffffff');
  });

  it('prints the badge text the user wrote, on screen and in the export alike', () => {
    const poster = tinyPoster();
    const own = { ...poster, text: { ...poster.text, badgeText: 'S41' } };
    const badgeOf = (p: typeof poster) =>
      [...computeFrame(p, { ...options, layoutId: 'swiss' }).under].find((i) => i.kind === 'badge');
    const badge = badgeOf(own);
    expect(badge?.kind === 'badge' && badge.text).toBe('S41');
    const auto = badgeOf(poster);
    expect(auto?.kind === 'badge' && auto.text).toBe('2');
    // Other layouts have no badge to print it in.
    const classic = computeFrame(own, options);
    expect([...classic.under, ...classic.over].some((i) => i.kind === 'badge')).toBe(false);
  });

  it('gives a several-line swiss badge the accent, not the first line’s color', () => {
    const poster = tinyPoster();
    const frame = computeFrame(poster, { ...options, layoutId: 'swiss' });
    const badge = [...frame.under, ...frame.over].find((i) => i.kind === 'badge');
    expect(badge?.kind === 'badge' && badge.fill).toBe(poster.palette.accent);
  });

  it('frames the museum print with two rules around the map', () => {
    const frame = computeFrame(tinyPoster(), { ...options, layoutId: 'framed' });
    const rules = frame.over.filter((i) => i.id.startsWith('map-frame'));
    expect(rules).toHaveLength(2);
    for (const rule of rules) {
      expect(rule.rect.x).toBeLessThan(frame.map.rect.x);
      expect(rule.rect.width).toBeGreaterThan(frame.map.rect.width);
    }
  });
});

describe('helpers', () => {
  it('snaps weights to what a font has', () => {
    expect(snapWeight('bebas-neue', 800)).toBe(400);
    expect(snapWeight('barlow', 650)).toBe(700);
    expect(snapWeight('inter', 1200)).toBe(900);
    expect(snapWeight('inter', 550)).toBe(550);
  });

  it('builds legend entries with readable text on each color', () => {
    const entries = legendEntries(tinyPoster());
    expect(entries.map((e) => e.label)).toEqual(['A1', 'B2']);
    expect(entries[1]?.detail).toBe('Bee line');
    expect(entries[0]?.onColor).toBe('#ffffff');
  });
});
