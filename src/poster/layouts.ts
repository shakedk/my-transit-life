// The poster layouts, as data (layout-spec.ts explains the units). Each layout has a portrait
// and a landscape arrangement; boxes are anchored to the poster's edges, so they hold for every
// A-size (portrait is 1,000 × 1,414 units, landscape 1,000 × 707).
//
//   classic     title band on top, framed-in map, legend and credits in a strip below
//   full-bleed  the map fills the paper; title, legend and facts on a card in a corner
//   swiss       International Typographic Style: a big line-number badge, heavy rules, a grid
//   framed      a museum print: wide margins, a double rule round the map, centered caption
//
// The schema's LAYOUT_IDS (src/domain/poster.ts) lists all four. PosterView's `layoutOverride`
// still draws a document in another layout than its own (the dev preview grid uses it).

import { LAYOUT_IDS, type LayoutId, type PosterFonts } from '@/domain/poster';
import type { LayoutRegions, LayoutSpec, TextSlotSpec, TextStyleSpec } from './layout-spec';

/** Every layout id this renderer knows: the schema's (kept under this name for its callers). */
export const RENDER_LAYOUT_IDS = LAYOUT_IDS;
export type RenderLayoutId = LayoutId;

/** A text style with the usual defaults. */
function text(style: Partial<TextStyleSpec> & Pick<TextStyleSpec, 'font' | 'size'>): TextStyleSpec {
  return {
    weight: 400,
    maxLines: 1,
    lineHeight: 1.15,
    align: 'left',
    valign: 'top',
    color: 'ink',
    ...style,
  };
}

function slot(
  box: TextSlotSpec['box'],
  style: Partial<TextStyleSpec> & Pick<TextStyleSpec, 'font' | 'size'>,
): TextSlotSpec {
  return { box, ...text(style) };
}

/** The footer every layout carries. */
function footer(box: TextSlotSpec['box'], size: number, align: 'left' | 'right' = 'right') {
  return slot(box, {
    font: 'body',
    size,
    weight: 600,
    tracking: 0.24,
    align,
    valign: 'bottom',
    opacity: 0.75,
  });
}

function attribution(
  box: TextSlotSpec['box'],
  size: number,
  maxLines: number,
  align: 'left' | 'right' | 'center',
  valign: 'top' | 'bottom' | 'middle' = 'bottom',
) {
  return slot(box, {
    font: 'body',
    size,
    minSize: size * 0.7,
    maxLines,
    lineHeight: 1.3,
    align,
    valign,
    opacity: 0.68,
  });
}

// --- classic ------------------------------------------------------------------------------------

function classic(orientation: 'portrait' | 'landscape'): LayoutRegions {
  const p = orientation === 'portrait';
  const m = p ? 60 : 44;
  const titleH = p ? 118 : 84;
  const subTop = m + titleH + 8;
  const subH = p ? 34 : 26;
  const ruleTop = subTop + subH + (p ? 18 : 12);
  const mapTop = ruleTop + (p ? 24 : 18);
  const bottom = p ? 168 : 112;
  const right = p ? m : 330;
  return {
    map: { box: { left: m, right: m, top: mapTop, bottom } },
    under: [{ box: { left: m, right: m, top: ruleTop, height: p ? 5 : 4 }, fill: 'accent' }],
    over: [],
    title: slot(
      { left: m, right, top: m, height: titleH },
      {
        font: 'title',
        size: titleH,
        minSize: titleH * 0.45,
        weight: 700,
        lineHeight: 1,
        uppercase: true,
        tracking: 0.01,
        valign: 'bottom',
      },
    ),
    subtitle: slot(
      { left: m, right, top: subTop, height: subH },
      { font: 'body', size: p ? 26 : 20, opacity: 0.8 },
    ),
    badge: null,
    legend: {
      box: { left: m, right: p ? 360 : 400, bottom: p ? 62 : 38, height: p ? 82 : 56 },
      text: text({ font: 'body', size: p ? 17 : 13, weight: 600 }),
      swatch: 'badge',
      align: 'left',
    },
    facts: slot(
      p
        ? { right: m, width: 280, bottom: 116, height: 20 }
        : { right: m, width: 280, top: m + 64, height: 18 },
      {
        font: 'body',
        size: p ? 12 : 11,
        weight: 600,
        uppercase: true,
        tracking: 0.14,
        align: 'right',
        valign: p ? 'bottom' : 'top',
      },
    ),
    attribution: attribution(
      { right: m, width: p ? 280 : 320, bottom: p ? 62 : 40, height: p ? 46 : 46 },
      p ? 8 : 7,
      4,
      'right',
    ),
    footer: footer({ right: m, width: 280, bottom: p ? 30 : 18, height: p ? 16 : 14 }, p ? 10 : 9),
  };
}

// --- full-bleed --------------------------------------------------------------------------------

function fullBleed(orientation: 'portrait' | 'landscape'): LayoutRegions {
  const p = orientation === 'portrait';
  const inset = p ? 44 : 34;
  const cardW = p ? 470 : 410;
  const cardH = p ? 300 : 250;
  const pad = p ? 30 : 26;
  const left = inset + pad;
  const width = cardW - 2 * pad;
  // Bottom-anchored rows inside the card, from the bottom up.
  const footerB = inset + pad * 0.6;
  const legendB = footerB + (p ? 26 : 22);
  const legendH = p ? 56 : 46;
  const subB = legendB + legendH + (p ? 14 : 10);
  const subH = p ? 46 : 38;
  const titleB = subB + subH + 4;
  const titleH = p ? 108 : 90;
  const factsB = titleB + titleH + 8;
  return {
    map: { box: { left: 0, right: 0, top: 0, bottom: 0 } },
    under: [],
    over: [
      {
        box: { left: inset, bottom: inset, width: cardW, height: cardH },
        fill: 'paper',
        opacity: 0.95,
        radius: 4,
      },
      {
        box: { right: 0, bottom: 0, width: p ? 470 : 520, height: p ? 22 : 18 },
        fill: 'paper',
        opacity: 0.85,
      },
    ],
    title: slot(
      { left, width, bottom: titleB, height: titleH },
      {
        font: 'title',
        size: p ? 80 : 66,
        minSize: 30,
        weight: 700,
        maxLines: 2,
        lineHeight: 0.98,
        uppercase: true,
        valign: 'bottom',
      },
    ),
    subtitle: slot(
      { left, width, bottom: subB, height: subH },
      { font: 'body', size: p ? 18 : 15, maxLines: 2, lineHeight: 1.25, opacity: 0.8 },
    ),
    badge: null,
    legend: {
      box: { left, width, bottom: legendB, height: legendH },
      text: text({ font: 'body', size: p ? 13 : 11, weight: 600 }),
      swatch: 'line',
      align: 'left',
    },
    facts: slot(
      { left, width, bottom: factsB, height: 16 },
      {
        font: 'body',
        size: p ? 11 : 10,
        weight: 600,
        uppercase: true,
        tracking: 0.16,
        opacity: 0.7,
        valign: 'bottom',
      },
    ),
    attribution: attribution(
      { right: 12, bottom: p ? 3 : 2, width: p ? 450 : 500, height: p ? 16 : 14 },
      p ? 6.5 : 5.5,
      2,
      'right',
      'middle',
    ),
    footer: footer({ left, width, bottom: footerB, height: 12 }, p ? 9 : 8, 'left'),
  };
}

// --- swiss --------------------------------------------------------------------------------------

function swiss(orientation: 'portrait' | 'landscape'): LayoutRegions {
  const p = orientation === 'portrait';
  const m = p ? 54 : 40;
  const badge = p ? 300 : 200;
  const col = m + badge + (p ? 30 : 28);
  const sideRight = p ? m : 340;
  const ruleTop = m + badge + (p ? 28 : 22);
  const mapTop = ruleTop + (p ? 34 : 24);
  const bottom = p ? 190 : 104;
  return {
    map: { box: { left: m, right: m, top: mapTop, bottom } },
    under: [
      { box: { left: m, right: m, top: ruleTop, height: p ? 12 : 9 }, fill: 'ink' },
      {
        box: { left: m, right: m, bottom: bottom - (p ? 22 : 16), height: p ? 3 : 2 },
        fill: 'ink',
      },
    ],
    over: [],
    badge: {
      box: { left: m, top: m, width: badge, height: badge },
      shape: 'square',
      fill: 'route',
      text: text({
        font: 'title',
        size: p ? 170 : 116,
        minSize: p ? 56 : 40,
        weight: 800,
        lineHeight: 1,
        align: 'center',
        valign: 'middle',
        color: 'onRoute',
        tracking: -0.02,
      }),
    },
    title: slot(
      { left: col, right: sideRight, top: m - (p ? 6 : 4), height: p ? 214 : 140 },
      {
        font: 'title',
        size: p ? 96 : 70,
        minSize: 34,
        weight: 800,
        maxLines: 3,
        lineHeight: 0.94,
        tracking: -0.01,
      },
    ),
    subtitle: slot(
      p
        ? { left: col, right: m, top: m + 222, height: badge - 222 }
        : { left: col, right: sideRight, top: m + 146, height: 54 },
      { font: 'body', size: p ? 24 : 18, maxLines: 2, lineHeight: 1.2, valign: 'bottom' },
    ),
    legend: {
      box: p
        ? { left: m, width: 600, bottom: 54, height: 100 }
        : { left: m, width: 620, bottom: 26, height: 54 },
      text: text({ font: 'body', size: p ? 19 : 14, weight: 700 }),
      swatch: 'badge',
      align: 'left',
    },
    facts: slot(
      p
        ? { right: m, width: 260, bottom: 120, height: 40 }
        : { right: m, width: 280, top: m, height: 40 },
      {
        font: 'body',
        size: p ? 14 : 12,
        weight: 700,
        maxLines: 2,
        uppercase: true,
        tracking: 0.06,
        align: 'right',
        valign: p ? 'bottom' : 'top',
      },
    ),
    attribution: attribution(
      p
        ? { right: m, width: 260, bottom: 54, height: 58 }
        : { right: m, width: 300, bottom: 36, height: 40 },
      p ? 7.5 : 6.5,
      5,
      'right',
    ),
    footer: footer({ right: m, width: 260, bottom: p ? 24 : 16, height: 14 }, p ? 9.5 : 8),
  };
}

// --- framed (museum print) ---------------------------------------------------------------------

function framed(orientation: 'portrait' | 'landscape'): LayoutRegions {
  const p = orientation === 'portrait';
  const side = p ? 110 : 80;
  const top = p ? 110 : 70;
  const mapBottom = p ? 380 : 200;
  return {
    map: {
      box: { left: side, right: side, top, bottom: mapBottom },
      frame: { width: p ? 1.6 : 1.2, color: 'ink', gap: p ? 12 : 9, outerWidth: p ? 0.8 : 0.6 },
    },
    under: [
      {
        box: {
          left: 500 - (p ? 30 : 25),
          width: p ? 60 : 50,
          bottom: p ? 200 : 92,
          height: p ? 2 : 1.5,
        },
        fill: 'accent',
      },
    ],
    over: [],
    title: slot(
      { left: side, right: side, bottom: p ? 262 : 128, height: p ? 74 : 52 },
      {
        font: 'title',
        size: p ? 64 : 46,
        minSize: 26,
        weight: 500,
        lineHeight: 1,
        uppercase: true,
        tracking: 0.16,
        align: 'center',
        valign: 'bottom',
      },
    ),
    subtitle: slot(
      { left: side, right: side, bottom: p ? 222 : 102, height: p ? 30 : 22 },
      { font: 'body', size: p ? 19 : 14, tracking: 0.04, align: 'center', opacity: 0.75 },
    ),
    badge: null,
    legend: {
      box: { left: side + 30, right: side + 30, bottom: p ? 124 : 50, height: p ? 58 : 34 },
      text: text({ font: 'body', size: p ? 14 : 10.5, weight: 500 }),
      swatch: 'line',
      align: 'center',
    },
    facts: slot(
      { left: side, right: side, bottom: p ? 92 : 33, height: p ? 18 : 13 },
      {
        font: 'body',
        size: p ? 11 : 8.5,
        weight: 500,
        uppercase: true,
        tracking: 0.22,
        align: 'center',
        opacity: 0.8,
      },
    ),
    attribution: attribution(
      { left: side, width: p ? 560 : 560, bottom: p ? 36 : 12, height: p ? 34 : 18 },
      p ? 7 : 5.5,
      3,
      'left',
    ),
    footer: footer({ right: side, width: 200, bottom: p ? 36 : 12, height: 14 }, p ? 9 : 7),
  };
}

export const LAYOUTS: Readonly<Record<RenderLayoutId, LayoutSpec>> = {
  classic: {
    id: 'classic',
    label: 'Classic',
    description: 'A title band on top, the map below, the legend and credits along the foot.',
    fonts: { title: 'bebas-neue', body: 'inter' },
    regions: { portrait: classic('portrait'), landscape: classic('landscape') },
  },
  'full-bleed': {
    id: 'full-bleed',
    label: 'Full bleed',
    description: 'The map fills the paper; the title sits on a card in the corner.',
    fonts: { title: 'bebas-neue', body: 'inter' },
    regions: { portrait: fullBleed('portrait'), landscape: fullBleed('landscape') },
  },
  swiss: {
    id: 'swiss',
    label: 'Swiss',
    description: 'A big line-number badge, heavy rules and a strict grid.',
    // A neo-grotesque, as the style's posters were set in.
    fonts: { title: 'archivo', body: 'inter' },
    regions: { portrait: swiss('portrait'), landscape: swiss('landscape') },
  },
  framed: {
    id: 'framed',
    label: 'Museum print',
    description: 'Wide margins, a double rule around the map and a centered caption.',
    // A serif title, as on a gallery label; labels stay in a sans for legibility on the map.
    fonts: { title: 'playfair-display', body: 'inter' },
    regions: { portrait: framed('portrait'), landscape: framed('landscape') },
  },
};

/** The spec for a layout id. Every schema id has one (this would not compile otherwise). */
export function layoutSpec(id: LayoutId): LayoutSpec {
  return LAYOUTS[id];
}

/** The fonts a layout is designed for (a copy, ready for a poster's `fonts`). */
export function layoutFonts(id: LayoutId): PosterFonts {
  const { title, body } = LAYOUTS[id].fonts;
  return { title, body };
}

/** The spec for any string; unknown ids get `classic`, so an odd document still draws. */
export function layoutSpecFor(id: string): LayoutSpec {
  return (LAYOUTS as Readonly<Record<string, LayoutSpec>>)[id] ?? LAYOUTS.classic;
}
