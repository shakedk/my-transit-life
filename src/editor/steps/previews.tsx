// Small drawings for the style panel's pickers: layout thumbnails and map background previews.
// Our own simple SVG (JSX), not screenshots of anyone's map.

import type { Basemap, LayoutId } from '@/domain/poster';
import { isDesignedStyle, type BasemapStyle } from '@/map/basemaps';
import { DESIGNED_INFO, designedColors, type PaletteColors } from '@/map/designed-styles';

/** A route-like squiggle across a thumbnail's map. */
function line(x: number, y: number, width: number) {
  return (
    <path
      d={`M${x} ${y + 9}c${width * 0.3} 0 ${width * 0.3}-8 ${width * 0.55}-8s${width * 0.25} 4 ${width * 0.45} 4`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      opacity="0.9"
    />
  );
}

/** A layout's thumbnail: where the map and the title sit on the page. */
export function LayoutThumb({ id, landscape }: { id: LayoutId; landscape: boolean }) {
  const w = landscape ? 56 : 40;
  const h = landscape ? 40 : 56;
  if (id === 'full-bleed') {
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <rect width={w} height={h} rx="2" fill="var(--thumb-map)" />
        {line(6, h * 0.25, w - 12)}
        <rect x="4" y={h - 12} width={w * 0.55} height="4" rx="1" fill="var(--thumb-ink)" />
        <rect
          x="4"
          y={h - 6}
          width={w * 0.35}
          height="2"
          rx="1"
          fill="var(--thumb-ink)"
          opacity="0.6"
        />
      </svg>
    );
  }
  if (id === 'swiss') {
    const badge = landscape ? 11 : 12;
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <rect width={w} height={h} rx="2" fill="var(--thumb-paper)" />
        <rect x="3" y="3" width={badge} height={badge} fill="var(--thumb-ink)" />
        <rect x={badge + 6} y="4" width={w * 0.42} height="4" rx="0.5" fill="var(--thumb-ink)" />
        <rect
          x={badge + 6}
          y="10"
          width={w * 0.3}
          height="2"
          rx="0.5"
          fill="var(--thumb-ink)"
          opacity="0.6"
        />
        <rect x="3" y={badge + 5} width={w - 6} height="1.6" fill="var(--thumb-ink)" />
        <rect
          x="3"
          y={badge + 9}
          width={w - 6}
          height={h - badge - 17}
          rx="1"
          fill="var(--thumb-map)"
        />
        {line(6, badge + 12, w - 12)}
        <rect x="3" y={h - 5} width={w * 0.35} height="2" rx="0.5" fill="var(--thumb-ink)" />
      </svg>
    );
  }
  if (id === 'framed') {
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <rect width={w} height={h} rx="2" fill="var(--thumb-paper)" />
        <rect x="5" y="5" width={w - 10} height={h - 19} rx="1" fill="var(--thumb-map)" />
        <rect
          x="2.5"
          y="2.5"
          width={w - 5}
          height={h - 5}
          rx="1.5"
          fill="none"
          stroke="var(--thumb-ink)"
          strokeWidth="1"
        />
        {line(8, h * 0.22, w - 16)}
        <rect
          x={w / 2 - w * 0.25}
          y={h - 10}
          width={w * 0.5}
          height="3.5"
          rx="1"
          fill="var(--thumb-ink)"
        />
      </svg>
    );
  }
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
      <rect width={w} height={h} rx="2" fill="var(--thumb-paper)" />
      <rect x="3" y="3" width={w - 6} height={h * 0.68} rx="1" fill="var(--thumb-map)" />
      {line(6, h * 0.2, w - 12)}
      <rect x="4" y={h * 0.68 + 7} width={w * 0.6} height="4.5" rx="1" fill="var(--thumb-ink)" />
      <rect
        x="4"
        y={h * 0.68 + 14}
        width={w * 0.4}
        height="2"
        rx="1"
        fill="var(--thumb-ink)"
        opacity="0.6"
      />
    </svg>
  );
}

interface MapColors {
  land: string;
  road: string;
  water: string;
  park: string;
}

const STYLE_COLORS: Record<string, MapColors> = {
  positron: { land: '#f2f2ef', road: '#ffffff', water: '#cad7e2', park: '#e6ece0' },
  liberty: { land: '#f6f1e9', road: '#ffffff', water: '#9fc6eb', park: '#cfe5bd' },
  bright: { land: '#f8f4f0', road: '#fcd38a', water: '#a0c8f0', park: '#d4e9c3' },
  dark: { land: '#2a2b2d', road: '#45474b', water: '#18212c', park: '#2f3530' },
  fiord: { land: '#45516e', road: '#5f6d8d', water: '#2f3a52', park: '#4a5873' },
};

const DEFAULT_PREVIEW_PALETTE: PaletteColors = {
  paper: '#f4f1ea',
  ink: '#1d1d1b',
  accent: '#1d1d1b',
};

/** The preview colors for a street style (ours from its recipe, with this palette). */
function previewColors(
  style: BasemapStyle,
  palette: PaletteColors | undefined,
): MapColors | undefined {
  if (!isDesignedStyle(style)) return STYLE_COLORS[style];
  const c = designedColors(style, palette ?? DEFAULT_PREVIEW_PALETTE);
  return { land: c.land, road: c.roadMajor, water: c.water, park: c.park };
}

/** A tiny stylized map in a background's colors (`palette` for the styles that follow it). */
export function MapPreview({ basemap, palette }: { basemap: Basemap; palette?: PaletteColors }) {
  if (basemap.kind === 'plain') {
    return (
      <svg
        width="100%"
        height="100%"
        viewBox="0 0 64 40"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect width="64" height="40" fill={basemap.color} />
      </svg>
    );
  }
  const c = previewColors(basemap.style, palette) ?? STYLE_COLORS['positron'];
  if (!c) return null;
  return (
    <svg
      width="100%"
      height="100%"
      viewBox="0 0 64 40"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="64" height="40" fill={c.land} />
      <path d="M0 30c10-4 18 2 28-2s16-10 36-6v18H0Z" fill={c.water} />
      <rect x="40" y="4" width="14" height="10" rx="2" fill={c.park} />
      <path
        d="M-2 12h68M20-2v44M-2 24l66-18M46 42 38-2"
        stroke={c.road}
        strokeWidth="2.4"
        fill="none"
      />
      <path d="M8-2v44M-2 4h68M30 42 56-2" stroke={c.road} strokeWidth="1.1" fill="none" />
    </svg>
  );
}

/** Friendlier names for the background choices. */
export function basemapName(basemap: Basemap, fallback: string): string {
  if (basemap.kind === 'plain') return 'Plain';
  if (isDesignedStyle(basemap.style)) return DESIGNED_INFO[basemap.style].label;
  const names: Record<string, string> = {
    positron: 'Light',
    liberty: 'Liberty',
    bright: 'Bright',
    dark: 'Dark',
    fiord: 'Fiord',
  };
  return names[basemap.style] ?? fallback;
}

export function sameBasemapChoice(a: Basemap, b: Basemap): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === 'openfreemap' && b.kind === 'openfreemap') return a.style === b.style;
  return true;
}

/** A look's card: a tiny poster in its paper, ink and map colors, with the poster's lines. */
export function LookPreview({
  basemap,
  palette,
  titleFont,
  lineColors,
}: {
  basemap: Basemap;
  palette: PaletteColors;
  /** CSS font family for the title's "Aa". */
  titleFont: string;
  /** Up to three of the poster's line colors (sample colors when it has none). */
  lineColors: readonly string[];
}) {
  const map =
    basemap.kind === 'plain'
      ? { land: basemap.color, road: basemap.color, water: basemap.color, park: basemap.color }
      : (previewColors(basemap.style, palette) ?? STYLE_COLORS['positron']);
  if (!map) return null;
  const colors = lineColors.length > 0 ? lineColors : ['#d6452c', '#2a7ab8', '#3f9a4a'];
  return (
    <svg width="100%" height="100%" viewBox="0 0 48 64" aria-hidden="true">
      <rect width="48" height="64" fill={palette.paper} />
      <text
        x="5"
        y="13"
        fontSize="9"
        fontWeight="700"
        fill={palette.ink}
        style={{ fontFamily: titleFont }}
      >
        Aa
      </text>
      <rect x="5" y="16" width="38" height="0.8" fill={palette.accent} />
      <svg
        x="5"
        y="19"
        width="38"
        height="38"
        viewBox="0 0 64 40"
        preserveAspectRatio="xMidYMid slice"
      >
        <rect width="64" height="40" fill={map.land} />
        <path d="M0 30c10-4 18 2 28-2s16-10 36-6v18H0Z" fill={map.water} />
        <path d="M-2 12h68M20-2v44M46 42 38-2" stroke={map.road} strokeWidth="1.6" fill="none" />
      </svg>
      {colors.slice(0, 3).map((color, i) => (
        <path
          key={color + String(i)}
          d={`M8 ${28 + i * 8}c8-6 14 6 22 0s8-4 10-2`}
          stroke={color}
          strokeWidth="2"
          strokeLinecap="round"
          fill="none"
        />
      ))}
    </svg>
  );
}
