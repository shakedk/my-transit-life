// Poster layouts as DATA. A layout spec places the map, the title, subtitle, line badge, legend,
// facts line, attribution and footer in boxes measured in poster units (the poster is always
// 1,000 units wide; src/domain/paper.ts), with font sizes in the same units. So a spec means the
// same thing on A4 and on A0, and two painters read it:
//   - the screen: PosterView turns the computed boxes into absolutely positioned DOM;
//   - the export (phase 3): a Canvas 2D painter draws the same boxes (paint-frame.ts).
// computeFrame() (compute-frame.ts) resolves a spec against a poster into absolute boxes with
// colors and text filled in; fitFrame() (fit-frame.ts) then sizes and wraps the text with a
// measuring function, so both painters break lines at the same places.

import type { FontId } from '@/domain/fonts';
import type { Orientation } from '@/domain/paper';

/**
 * A box placed by its distances from the poster's edges, in poster units. Give two of
 * left/right/width and two of top/bottom/height (left and top win when all three are given).
 */
export interface BoxSpec {
  left?: number;
  right?: number;
  width?: number;
  top?: number;
  bottom?: number;
  height?: number;
}

/** A color by role, resolved against the poster (palette, routes, background). */
export type ColorRole =
  | 'paper'
  | 'ink'
  | 'accent'
  /** The first route's color (the accent when there are no routes). */
  | 'route'
  /** Readable text on `route`. */
  | 'onRoute'
  /** Readable text on `accent`. */
  | 'onAccent'
  /** The map's own background color. */
  | 'map'
  | { hex: string };

export interface TextStyleSpec {
  /** Which of the poster's two fonts. */
  font: 'title' | 'body';
  /** CSS weight; snapped to what the font has (fonts.ts). */
  weight: number;
  /** Largest size, poster units (cap height is about 0.7 of it). */
  size: number;
  /** Smallest size when shrinking to fit (default: half of `size`). */
  minSize?: number;
  maxLines: number;
  /** Line height as a multiple of the size. */
  lineHeight: number;
  /** Letter spacing in em. */
  tracking?: number;
  uppercase?: boolean;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  color: ColorRole;
  /** 0–1 (default 1). */
  opacity?: number;
}

export interface TextSlotSpec extends TextStyleSpec {
  box: BoxSpec;
}

export interface RectSpec {
  box: BoxSpec;
  fill: ColorRole | null;
  stroke?: ColorRole;
  strokeWidth?: number;
  radius?: number;
  opacity?: number;
}

export interface MapSpec {
  box: BoxSpec;
  /** A rule around the map, and optionally a second one `gap` units outside it. */
  frame?: { width: number; color: ColorRole; gap?: number; outerWidth?: number };
}

export interface LegendSpec {
  box: BoxSpec;
  text: TextStyleSpec;
  /** How each route is shown: a short line, a badge with its name in it, or a dot. */
  swatch: 'line' | 'badge' | 'dot';
  /** Rows are aligned like this. */
  align: 'left' | 'center';
}

export interface BadgeSpec {
  box: BoxSpec;
  shape: 'square' | 'circle' | 'rounded';
  fill: ColorRole;
  text: TextStyleSpec;
}

/** Everything on one orientation of a layout. Null slots are left out. */
export interface LayoutRegions {
  map: MapSpec;
  /** Bands, cards and rules, painted first (under the map and the text). */
  under: RectSpec[];
  /** Rules painted over the map (frames that overlap it). */
  over: RectSpec[];
  title: TextSlotSpec | null;
  subtitle: TextSlotSpec | null;
  /** A big line number (Swiss layout). */
  badge: BadgeSpec | null;
  legend: LegendSpec | null;
  /** The data line: lines, stops and coordinates. */
  facts: TextSlotSpec | null;
  /** Data and map credits: required whenever there is data or a tiled map. */
  attribution: TextSlotSpec;
  /** "transitlife.co". */
  footer: TextSlotSpec;
}

export interface LayoutSpec {
  id: string;
  /** Shown in the style panel. */
  label: string;
  description: string;
  /**
   * The fonts the layout is designed for. Picking the layout in the editor applies them, unless
   * the user picked fonts themselves (the poster's `fontsChosenByUser`).
   */
  fonts: { readonly title: FontId; readonly body: FontId };
  regions: Readonly<Record<Orientation, LayoutRegions>>;
}

// --- Computed (absolute) frame --------------------------------------------------------------

/** A rectangle in poster units, from the poster's top-left corner. */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A text style with the font and color resolved. */
export interface TextStyle {
  fontId: FontId;
  /** CSS font-family list (fonts.ts). */
  family: string;
  weight: number;
  size: number;
  minSize: number;
  maxLines: number;
  lineHeight: number;
  /** Letter spacing in em. */
  tracking: number;
  uppercase: boolean;
  align: 'left' | 'center' | 'right';
  valign: 'top' | 'middle' | 'bottom';
  color: string;
  opacity: number;
}

export interface LegendEntry {
  routeId: string;
  color: string;
  /** Readable text color on `color`. */
  onColor: string;
  /** The line's short name ("U2"), or its name when it has no short name. */
  label: string;
  /** The longer name shown after the label, or an empty string. */
  detail: string;
}

/** One thing painted on the frame. A rect's stroke lies inside the rect, like a CSS border. */
export type FrameItem =
  | {
      kind: 'rect';
      id: string;
      rect: Rect;
      fill: string | null;
      stroke: string | null;
      strokeWidth: number;
      radius: number;
      opacity: number;
    }
  | {
      kind: 'text';
      id: 'title' | 'subtitle' | 'facts' | 'attribution' | 'footer';
      rect: Rect;
      text: string;
      /** True when the text is a stand-in for an empty field (screen only, never exported). */
      placeholder: boolean;
      style: TextStyle;
    }
  | {
      kind: 'badge';
      id: 'badge';
      rect: Rect;
      shape: BadgeSpec['shape'];
      fill: string;
      text: string;
      style: TextStyle;
    }
  | {
      kind: 'legend';
      id: 'legend';
      rect: Rect;
      entries: LegendEntry[];
      swatch: LegendSpec['swatch'];
      align: LegendSpec['align'];
      style: TextStyle;
    };

/** A poster's frame, resolved: what to paint around (and over) the map. */
export interface PosterFrame {
  layoutId: string;
  /** Poster size in poster units (width is always 1,000). */
  width: number;
  height: number;
  /** The paper color. */
  background: string;
  map: {
    rect: Rect;
    /** The color behind the routes (plain color or tile background). */
    background: string;
  };
  /** Paint order: everything under the map, then the map, then `over`. */
  under: FrameItem[];
  over: FrameItem[];
}
