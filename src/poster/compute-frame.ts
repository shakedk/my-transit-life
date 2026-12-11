// Resolves a layout spec against a poster: absolute boxes in poster units, colors from the
// palette and routes, fonts from the poster's choice, and the text each slot shows. Pure: the
// screen (PosterView) and the export painter (phase 3) both start from its result.

import { FONTS, type FontId } from '@/domain/fonts';
import { posterUnits } from '@/domain/paper';
import type { Poster } from '@/domain/poster';
import { readableOn } from '@/map/color';
import { withHebrewFallback } from '@/text/fonts';
import { posterAttribution, posterFacts, lineBadgeText } from './content';
import type {
  BoxSpec,
  ColorRole,
  FrameItem,
  LayoutRegions,
  LegendEntry,
  PosterFrame,
  Rect,
  RectSpec,
  TextSlotSpec,
  TextStyle,
  TextStyleSpec,
} from './layout-spec';
import { layoutSpecFor } from './layouts';

/** One axis of a box: [start, length] from two of start/end/length (centered with neither). */
function axis(
  start: number | undefined,
  end: number | undefined,
  length: number | undefined,
  total: number,
): [number, number] {
  if (start !== undefined && end !== undefined) return [start, Math.max(0, total - start - end)];
  if (start !== undefined) return [start, Math.max(0, length ?? total - start)];
  if (end !== undefined) {
    const len = Math.max(0, length ?? total - end);
    return [total - end - len, len];
  }
  const len = Math.max(0, length ?? total);
  return [(total - len) / 2, len];
}

/** Resolves an edge-anchored box on a poster of `size` (layout-spec.ts BoxSpec). */
export function resolveBox(box: BoxSpec, size: { width: number; height: number }): Rect {
  const [x, width] = axis(box.left, box.right, box.width, size.width);
  const [y, height] = axis(box.top, box.bottom, box.height, size.height);
  return { x, y, width, height };
}

/** The nearest weight the font has (variable fonts: any weight in their range). */
export function snapWeight(fontId: FontId, weight: number): number {
  const info = FONTS[fontId];
  const weights = info.weights;
  const [lo, hi] = weights;
  if (info.family.includes('Variable') && lo !== undefined && hi !== undefined) {
    return Math.min(hi, Math.max(lo, weight));
  }
  let best = weights[0] ?? 400;
  for (const w of weights) if (Math.abs(w - weight) < Math.abs(best - weight)) best = w;
  return best;
}

export interface FrameOptions {
  /** The color behind the routes (src/map/basemaps.ts basemapBackground). */
  mapBackground: string;
  /** The map credit to print (src/map/basemaps.ts basemapAttribution), or null. */
  mapAttribution: string | null;
  /** Draw in another layout than the document's; default: the document's layout. */
  layoutId?: string | undefined;
  /** Show stand-in text for an empty title (screen only). */
  placeholders?: boolean | undefined;
}

interface Resolver {
  color: (role: ColorRole) => string;
  style: (spec: TextStyleSpec) => TextStyle;
}

function resolver(poster: Poster, mapBackground: string): Resolver {
  const { palette } = poster;
  // One line's poster wears its color; several lines' wear the accent (the first line's color
  // would read as that line's badge).
  const only = poster.routes.length === 1 ? poster.routes[0] : undefined;
  const route = only?.color ?? palette.accent;
  const onColor = (bg: string): string =>
    readableOn(bg, ['#ffffff', palette.ink, palette.paper, '#000000'], 3);
  const roles: Readonly<Record<Exclude<ColorRole, { hex: string }>, string>> = {
    paper: palette.paper,
    ink: palette.ink,
    accent: palette.accent,
    route,
    onRoute: onColor(route),
    onAccent: onColor(palette.accent),
    map: mapBackground,
  };
  const color = (role: ColorRole): string => (typeof role === 'object' ? role.hex : roles[role]);
  const style = (spec: TextStyleSpec): TextStyle => {
    const fontId = spec.font === 'title' ? poster.fonts.title : poster.fonts.body;
    return {
      fontId,
      family: withHebrewFallback(FONTS[fontId].family),
      weight: snapWeight(fontId, spec.weight),
      size: spec.size,
      minSize: spec.minSize ?? spec.size * 0.5,
      maxLines: spec.maxLines,
      lineHeight: spec.lineHeight,
      tracking: spec.tracking ?? 0,
      uppercase: spec.uppercase ?? false,
      align: spec.align,
      valign: spec.valign,
      color: color(spec.color),
      opacity: spec.opacity ?? 1,
    };
  };
  return { color, style };
}

function rectItem(id: string, spec: RectSpec, size: Size, r: Resolver): FrameItem {
  return {
    kind: 'rect',
    id,
    rect: resolveBox(spec.box, size),
    fill: spec.fill === null ? null : r.color(spec.fill),
    stroke: spec.stroke ? r.color(spec.stroke) : null,
    strokeWidth: spec.strokeWidth ?? 0,
    radius: spec.radius ?? 0,
    opacity: spec.opacity ?? 1,
  };
}

type Size = { width: number; height: number };
type TextId = Extract<FrameItem, { kind: 'text' }>['id'];

function textItem(
  id: TextId,
  spec: TextSlotSpec | null,
  value: string,
  placeholder: string | null,
  size: Size,
  r: Resolver,
): FrameItem | null {
  if (!spec) return null;
  const trimmed = value.trim();
  if (trimmed.length === 0 && placeholder === null) return null;
  return {
    kind: 'text',
    id,
    rect: resolveBox(spec.box, size),
    text: trimmed.length > 0 ? trimmed : (placeholder ?? ''),
    placeholder: trimmed.length === 0,
    style: r.style(spec),
  };
}

/** The legend's entries: one per route, in poster order. */
export function legendEntries(poster: Poster): LegendEntry[] {
  const { palette } = poster;
  return poster.routes.map((route) => {
    const label = route.shortName.trim() || route.name.trim() || 'Line';
    const name = route.name.trim();
    return {
      routeId: route.id,
      color: route.color,
      onColor: readableOn(route.color, ['#ffffff', palette.ink, '#000000'], 3),
      label,
      detail: name && name !== label ? name : '',
    };
  });
}

/** The poster's frame for its layout (or `options.layoutId`), see the top of the file. */
export function computeFrame(poster: Poster, options: FrameOptions): PosterFrame {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const spec = layoutSpecFor(options.layoutId ?? poster.layout.id);
  const regions: LayoutRegions = spec.regions[poster.layout.orientation];
  const r = resolver(poster, options.mapBackground);
  const under: FrameItem[] = regions.under.map((rect, i) => rectItem(`under-${i}`, rect, size, r));
  const over: FrameItem[] = regions.over.map((rect, i) => rectItem(`over-${i}`, rect, size, r));
  const mapRect = resolveBox(regions.map.box, size);

  // A rule around the map (and a second, thinner one outside it), painted over the map's edge.
  const frame = regions.map.frame;
  if (frame) {
    const stroke = r.color(frame.color);
    // Strokes sit inside their rect (like a CSS border): the ring's rect is its outer edge.
    const ring = (id: string, inset: number, width: number): FrameItem => ({
      kind: 'rect',
      id,
      rect: {
        x: mapRect.x - inset - width,
        y: mapRect.y - inset - width,
        width: mapRect.width + 2 * (inset + width),
        height: mapRect.height + 2 * (inset + width),
      },
      fill: null,
      stroke,
      strokeWidth: width,
      radius: 0,
      opacity: 1,
    });
    over.unshift(ring('map-frame', 0, frame.width));
    if (frame.gap !== undefined)
      over.unshift(ring('map-frame-outer', frame.gap, frame.outerWidth ?? frame.width / 2));
  }

  const placeholders = options.placeholders ?? false;
  const texts: (FrameItem | null)[] = [
    textItem(
      'title',
      regions.title,
      poster.text.title,
      placeholders ? 'Your poster title' : null,
      size,
      r,
    ),
    textItem('subtitle', regions.subtitle, poster.text.subtitle, null, size, r),
    textItem('facts', regions.facts, posterFacts(poster), null, size, r),
    textItem(
      'attribution',
      regions.attribution,
      posterAttribution(poster, options.mapAttribution),
      null,
      size,
      r,
    ),
    textItem('footer', regions.footer, 'transitlife.co', null, size, r),
  ];
  const content: FrameItem[] = texts.filter((t): t is FrameItem => t !== null);

  if (regions.badge) {
    const badgeText = lineBadgeText(poster);
    if (badgeText) {
      content.unshift({
        kind: 'badge',
        id: 'badge',
        rect: resolveBox(regions.badge.box, size),
        shape: regions.badge.shape,
        fill: r.color(regions.badge.fill),
        text: badgeText,
        style: r.style(regions.badge.text),
      });
    }
  }
  if (regions.legend && poster.routes.length > 0) {
    content.push({
      kind: 'legend',
      id: 'legend',
      rect: resolveBox(regions.legend.box, size),
      entries: legendEntries(poster),
      swatch: regions.legend.swatch,
      align: regions.legend.align,
      style: r.style(regions.legend.text),
    });
  }

  // Text that sits on the map (full-bleed's card) must paint over it; elsewhere it is under.
  const onMap = (item: FrameItem): boolean => overlaps(item.rect, mapRect);
  return {
    layoutId: spec.id,
    width: size.width,
    height: size.height,
    background: poster.palette.paper,
    map: { rect: mapRect, background: options.mapBackground },
    under: [...under, ...content.filter((item) => !onMap(item))],
    over: [...over, ...content.filter(onMap)],
  };
}

/** True when two rectangles share some area. */
export function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}
