// Color helpers for the map and the poster frame: parse CSS colors (the basemap styles use hex,
// rgb(), hsl() and a few names), mix and desaturate them, and pick readable text colors.
// Pure functions, no browser APIs, so the export painter and the tests use the same math.

/** Red, green, blue 0–255 and alpha 0–1. */
export interface Rgba {
  r: number;
  g: number;
  b: number;
  a: number;
}

/** deck.gl's color: [r, g, b, a] with every part 0–255. */
export type DeckColor = [number, number, number, number];

const NAMED: Readonly<Record<string, Rgba>> = {
  white: { r: 255, g: 255, b: 255, a: 1 },
  black: { r: 0, g: 0, b: 0, a: 1 },
  transparent: { r: 0, g: 0, b: 0, a: 0 },
  gray: { r: 128, g: 128, b: 128, a: 1 },
  grey: { r: 128, g: 128, b: 128, a: 1 },
  snow: { r: 255, g: 250, b: 250, a: 1 },
};

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Parses `#rgb`, `#rrggbb`, `#rrggbbaa`, `rgb()/rgba()`, `hsl()/hsla()` and a few names. */
export function parseColor(input: string): Rgba | null {
  const s = input.trim().toLowerCase();
  const named = NAMED[s];
  if (named) return { ...named };
  if (s.startsWith('#')) return parseHex(s);
  const fn = /^(rgba?|hsla?)\(([^)]*)\)$/.exec(s);
  if (!fn) return null;
  const parts = (fn[2] ?? '')
    .split(/[\s,/]+/)
    .filter((p) => p.length > 0)
    .map((p) =>
      p.endsWith('%') ? { v: Number(p.slice(0, -1)), pct: true } : { v: Number(p), pct: false },
    );
  const [p0, p1, p2, p3] = parts;
  if (!p0 || !p1 || !p2 || parts.length > 4 || parts.some((p) => !Number.isFinite(p.v)))
    return null;
  const alpha = p3 ? clamp(p3.pct ? p3.v / 100 : p3.v, 0, 1) : 1;
  if (fn[1]?.startsWith('rgb')) {
    const ch = (p: { v: number; pct: boolean }): number =>
      clamp(Math.round(p.pct ? (p.v / 100) * 255 : p.v), 0, 255);
    return { r: ch(p0), g: ch(p1), b: ch(p2), a: alpha };
  }
  return { ...hslToRgb(p0.v, clamp(p1.v, 0, 100) / 100, clamp(p2.v, 0, 100) / 100), a: alpha };
}

function parseHex(s: string): Rgba | null {
  const hex = s.slice(1);
  if (!/^[0-9a-f]+$/.test(hex)) return null;
  if (hex.length === 3 || hex.length === 4) {
    const [r, g, b, a] = hex.split('').map((c) => parseInt(c + c, 16));
    return { r: r ?? 0, g: g ?? 0, b: b ?? 0, a: a === undefined ? 1 : a / 255 };
  }
  if (hex.length === 6 || hex.length === 8) {
    const at = (i: number): number => parseInt(hex.slice(i, i + 2), 16);
    return { r: at(0), g: at(2), b: at(4), a: hex.length === 8 ? at(6) / 255 : 1 };
  }
  return null;
}

/** HSL (hue in degrees, saturation and lightness 0–1) to RGB 0–255. */
export function hslToRgb(h: number, s: number, l: number): { r: number; g: number; b: number } {
  const hue = (((h % 360) + 360) % 360) / 360;
  if (s === 0) {
    const v = Math.round(l * 255);
    return { r: v, g: v, b: v };
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t0: number): number => {
    let t = t0;
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  return {
    r: Math.round(channel(hue + 1 / 3) * 255),
    g: Math.round(channel(hue) * 255),
    b: Math.round(channel(hue - 1 / 3) * 255),
  };
}

/** A color as `rgba(r, g, b, a)` (what MapLibre styles accept) or `#rrggbb` when opaque. */
export function formatColor(c: Rgba): string {
  const r = clamp(Math.round(c.r), 0, 255);
  const g = clamp(Math.round(c.g), 0, 255);
  const b = clamp(Math.round(c.b), 0, 255);
  if (c.a >= 1) return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return `rgba(${r}, ${g}, ${b}, ${Math.round(clamp(c.a, 0, 1) * 1000) / 1000})`;
}

/** A `#rrggbb` color (the poster's format) as deck.gl's [r, g, b, a]. Bad input is mid gray. */
export function hexToDeck(hex: string, alpha = 255): DeckColor {
  const c = parseColor(hex);
  return c ? [c.r, c.g, c.b, alpha] : [128, 128, 128, alpha];
}

/** Mixes `a` toward `b` by `t` (0 = a, 1 = b), alpha included. */
export function mix(a: Rgba, b: Rgba, t: number): Rgba {
  const k = clamp(t, 0, 1);
  return {
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
    a: a.a + (b.a - a.a) * k,
  };
}

/** Removes `amount` (0–1) of the color's saturation, keeping its perceived lightness. */
export function desaturate(c: Rgba, amount: number): Rgba {
  const y = 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
  return mix(c, { r: y, g: y, b: y, a: c.a }, amount);
}

/** An sRGB channel (0–255) as linear light. */
function linear(v: number): number {
  const s = v / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance, 0 (black) to 1 (white). */
export function luminance(c: Rgba): number {
  const lin = linear;
  return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
}

/** WCAG contrast ratio between two opaque colors, 1 to 21. */
export function contrast(a: Rgba, b: Rgba): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** True when the color is dark enough that light text reads better on it. */
export function isDark(hex: string): boolean {
  const c = parseColor(hex);
  return c ? luminance(c) < 0.25 : false;
}

/**
 * The first of `candidates` that reaches `minContrast` against `background`, else the candidate
 * with the best contrast. Used for text on route-colored badges and labels over dark maps.
 */
export function readableOn(
  background: string,
  candidates: readonly string[],
  minContrast = 4.5,
): string {
  const bg = parseColor(background);
  if (!bg || candidates.length === 0) return candidates[0] ?? '#000000';
  let best = candidates[0] ?? '#000000';
  let bestRatio = 0;
  for (const candidate of candidates) {
    const c = parseColor(candidate);
    if (!c) continue;
    const ratio = contrast(bg, c);
    if (ratio >= minContrast) return candidate;
    if (ratio > bestRatio) {
      best = candidate;
      bestRatio = ratio;
    }
  }
  return best;
}
