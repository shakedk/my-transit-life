// A light, static thumbnail of a saved poster for the "My posters" list: paper, map area, the
// routes as simple lines, and the title. Plain SVG from the document (no map library, no WebGL),
// so a list of many posters stays cheap. PosterView draws the real thing.

import { useMemo } from 'react';
import { longestLine } from '@/data/geometry';
import { FONTS } from '@/domain/fonts';
import type { LonLat } from '@/domain/geo';
import { posterUnits } from '@/domain/paper';
import type { Poster } from '@/domain/poster';

function mercator([lon, lat]: LonLat): [number, number] {
  const sin = Math.sin((Math.max(-85, Math.min(85, lat)) * Math.PI) / 180);
  return [lon / 360, -Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)];
}

const MAP_BOX: Record<Poster['layout']['id'], { x: number; y: number; w: number; h: number }> = {
  classic: { x: 0.04, y: 0.03, w: 0.92, h: 0.72 },
  'full-bleed': { x: 0, y: 0, w: 1, h: 1 },
  swiss: { x: 0.054, y: 0.294, w: 0.892, h: 0.571 },
  framed: { x: 0.08, y: 0.06, w: 0.84, h: 0.72 },
};

export function PosterThumbnail({ poster }: { poster: Poster }) {
  const size = posterUnits(poster.layout.paper, poster.layout.orientation);
  const box = MAP_BOX[poster.layout.id];
  const map = {
    x: box.x * size.width,
    y: box.y * size.height,
    w: box.w * size.width,
    h: box.h * size.height,
  };
  const mapColor =
    poster.basemap.kind === 'plain' ? poster.basemap.color : poster.basemap.fallbackColor;

  const paths = useMemo(() => {
    const lines = poster.routes.map((r) => ({
      id: r.id,
      color: r.color,
      points: (longestLine(r.geometry.coordinates) ?? []).map(mercator),
    }));
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const line of lines) {
      for (const [x, y] of line.points) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
    if (!Number.isFinite(minX)) return [];
    const spanX = Math.max(maxX - minX, 1e-9);
    const spanY = Math.max(maxY - minY, 1e-9);
    const scale = Math.min((map.w * 0.8) / spanX, (map.h * 0.8) / spanY);
    const offsetX = map.x + (map.w - spanX * scale) / 2;
    const offsetY = map.y + (map.h - spanY * scale) / 2;
    return lines.map((l) => ({
      id: l.id,
      color: l.color,
      d: l.points
        .map(
          (p, i) =>
            `${i === 0 ? 'M' : 'L'}${(offsetX + (p[0] - minX) * scale).toFixed(1)} ${(offsetY + (p[1] - minY) * scale).toFixed(1)}`,
        )
        .join(''),
    }));
  }, [poster.routes, map.x, map.y, map.w, map.h]);

  const titleY =
    poster.layout.id === 'full-bleed' ? size.height * 0.9 : map.y + map.h + size.height * 0.1;
  return (
    <svg
      viewBox={`0 0 ${size.width} ${size.height}`}
      width="100%"
      height="100%"
      preserveAspectRatio="xMidYMid meet"
      aria-hidden="true"
    >
      <rect width={size.width} height={size.height} fill={poster.palette.paper} />
      <rect x={map.x} y={map.y} width={map.w} height={map.h} fill={mapColor} />
      {poster.layout.id === 'framed' ? (
        <rect
          x={size.width * 0.03}
          y={size.width * 0.03}
          width={size.width * 0.94}
          height={size.height - size.width * 0.06}
          fill="none"
          stroke={poster.palette.accent}
          strokeWidth={6}
        />
      ) : null}
      {paths.map((p) => (
        <path
          key={p.id}
          d={p.d}
          fill="none"
          stroke={p.color}
          strokeWidth={14}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
      {poster.text.title ? (
        <text
          x={poster.layout.id === 'framed' ? size.width / 2 : size.width * 0.06}
          y={titleY}
          textAnchor={poster.layout.id === 'framed' ? 'middle' : 'start'}
          fill={poster.palette.ink}
          fontFamily={FONTS[poster.fonts.title].family}
          fontSize={size.width * 0.09}
        >
          {poster.text.title.slice(0, 40)}
        </text>
      ) : null}
    </svg>
  );
}
