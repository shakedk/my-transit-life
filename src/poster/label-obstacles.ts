// What automatic stop labels must not cover: the stickers, and whatever the layout paints over
// the map (full-bleed's title card, its legend and credits). Pure, from the fitted frame's boxes
// and the document's stickers, so the screen and the export place labels the same way:
//
//   const obstacles = labelObstacles(frame, poster.stickers, mapPxPerUnit)
//   createPosterLayers({ ..., labelObstacles: obstacles })
//
// Boxes come out in CSS pixels of the map (its top-left is 0, 0), at `pxPerUnit` pixels per
// poster unit (the poster's CSS width / 1,000).

import type { Sticker } from '@/domain/poster';
import type { LabelObstacle } from '@/map/box-grid';
import type { PosterFrame } from './layout-spec';

/** A sticker's size in poster units: `size` of the width wide, as tall as its image's aspect. */
export function stickerSize(
  sticker: Sticker,
  posterWidth: number,
): { width: number; height: number } {
  const width = sticker.size * posterWidth;
  const source = sticker.source;
  const aspect =
    source.kind === 'upload' && source.width > 0 && source.height > 0
      ? source.height / source.width
      : 1;
  return { width, height: width * aspect };
}

/** Stickers and cards over the map, as label obstacles in the map's CSS pixels. */
export function labelObstacles(
  frame: Pick<PosterFrame, 'width' | 'height' | 'map' | 'over'>,
  stickers: readonly Sticker[],
  pxPerUnit: number,
): LabelObstacle[] {
  const map = frame.map.rect;
  const k = Math.max(0, pxPerUnit);
  const out: LabelObstacle[] = [];
  const add = (cx: number, cy: number, w: number, h: number, rotation: number): void => {
    // Leave out what cannot reach the map (with room for a turned corner).
    const r = Math.hypot(w, h) / 2;
    if (cx + r < map.x || cx - r > map.x + map.width) return;
    if (cy + r < map.y || cy - r > map.y + map.height) return;
    out.push({
      cx: (cx - map.x) * k,
      cy: (cy - map.y) * k,
      halfWidth: (w / 2) * k,
      halfHeight: (h / 2) * k,
      rotation,
    });
  };
  for (const item of frame.over) {
    // Rules around the map (unfilled rectangles) only draw its edge: not an obstacle.
    if (item.kind === 'rect' && item.fill === null) continue;
    const r = item.rect;
    add(r.x + r.width / 2, r.y + r.height / 2, r.width, r.height, 0);
  }
  for (const sticker of stickers) {
    const { width, height } = stickerSize(sticker, frame.width);
    add(sticker.x * frame.width, sticker.y * frame.height, width, height, sticker.rotation);
  }
  return out;
}
