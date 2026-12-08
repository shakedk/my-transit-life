'use client';
// Agent B (map/render) owns this file. PLACEHOLDER: replace the body, keep the props.
//
// Draws a whole poster from its document: paper, layout, map (basemap + routes side by side
// with transit-braid + stops and labels), title, stickers. It reads nothing but its props, so
// the editor preview and the export draw the same thing. The real map part must load on the
// client only (next/dynamic with ssr: false): deck.gl, MapLibre and Mapbox need the browser.

import type { CSSProperties } from 'react';
import { FONTS } from '@/domain/fonts';
import type { LonLat } from '@/domain/geo';
import type { Poster, PosterView as MapView, Sticker } from '@/domain/poster';
import { posterUnits } from '@/domain/paper';

/** Something on the poster the user can select (and, in phase 3, drag). */
export type PosterSelection =
  | { kind: 'route'; id: string }
  | { kind: 'stop'; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'sticker'; id: string };

export interface PosterViewProps {
  poster: Poster;
  /** NEXT_PUBLIC_MAPBOX_TOKEN when set; without it Mapbox backgrounds draw their fallback color. */
  mapboxToken?: string | null | undefined;
  /** True in the editor (pan, zoom, select, drag); false for thumbnails and export. */
  interactive?: boolean | undefined;
  /** The user panned, zoomed or rotated the map (zoom at POSTER_WIDTH_UNITS, see paper.ts). */
  onViewChange?: ((view: MapView) => void) | undefined;
  onSelect?: ((selection: PosterSelection | null) => void) | undefined;
  /** Phase 3 drags: a stop moved, a label moved (offset in poster units), a sticker changed. */
  onStopMove?: ((stopId: string, position: LonLat) => void) | undefined;
  onLabelMove?: ((stopId: string, offset: [number, number]) => void) | undefined;
  onStickerChange?: ((sticker: Sticker) => void) | undefined;
  className?: string | undefined;
}

export function PosterView({ poster, className }: PosterViewProps) {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const background =
    poster.basemap.kind === 'plain' ? poster.basemap.color : poster.basemap.fallbackColor;
  const style: CSSProperties = {
    aspectRatio: `${size.width} / ${size.height}`,
    background: poster.palette.paper,
    color: poster.palette.ink,
    display: 'flex',
    flexDirection: 'column',
    padding: '4%',
    gap: '3%',
  };
  return (
    <figure
      className={className}
      style={{ ...style, margin: 0 }}
      aria-label={`Poster preview: ${poster.text.title || 'untitled'}`}
      data-testid="poster-view"
    >
      <div style={{ flex: 1, background }} />
      <div style={{ fontFamily: FONTS[poster.fonts.title].family, fontSize: '2rem' }}>
        {poster.text.title || 'Your title'}
      </div>
      <div style={{ fontFamily: FONTS[poster.fonts.body].family }}>{poster.text.subtitle}</div>
    </figure>
  );
}
