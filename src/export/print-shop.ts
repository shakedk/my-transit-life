// The frame for a print shop (owner's answer 13; the page geometry is in plan.ts): a trimmed
// print may be cut up to the bleed's width off, so
//   - text, the badge and the legend keep PRINT_SHOP.safeMm inside the trim (only full-bleed's
//     credit strip sits closer, and it moves in);
//   - a panel that meets the poster's edge (full-bleed's credit strip) runs on into the bleed,
//     and grows inward by as much as the text on it moved, so the text stays on it.
// The map's own run into the bleed is the plan's (planExport). Everything else stays put.

import { paperMm, POSTER_WIDTH_UNITS, type Orientation, type PaperSize } from '@/domain/paper';
import type { FrameItem, PosterFrame, Rect } from '@/poster/layout-spec';
import { PRINT_SHOP } from './plan';

/** PRINT_SHOP's safe margin and bleed in poster units, for this paper. */
export function printShopUnits(
  paper: PaperSize,
  orientation: Orientation,
): { safe: number; bleed: number } {
  const perMm = POSTER_WIDTH_UNITS / paperMm(paper, orientation).width;
  return { safe: PRINT_SHOP.safeMm * perMm, bleed: PRINT_SHOP.bleedMm * perMm };
}

type Side = 'left' | 'top' | 'right' | 'bottom';

/** Distances from a rect to each edge of the poster. */
function gaps(r: Rect, frame: Pick<PosterFrame, 'width' | 'height'>): Record<Side, number> {
  return {
    left: r.x,
    top: r.y,
    right: frame.width - r.x - r.width,
    bottom: frame.height - r.y - r.height,
  };
}

/** The move along one axis that keeps [start, start + size] `safe` inside [0, total]. */
function inward(start: number, size: number, total: number, safe: number): number {
  if (size > total - 2 * safe) return safe - start; // too big to fit: align to the near side
  if (start < safe) return safe - start;
  if (start + size > total - safe) return total - safe - (start + size);
  return 0;
}

const TOUCH = 0.5;

/** The frame moved and grown for a print shop (see the top of the file). */
export function printShopFrame(frame: PosterFrame, safe: number, bleed: number): PosterFrame {
  // How far content moved in from each side (the panels under it grow by as much).
  const moved: Record<Side, number> = { left: 0, top: 0, right: 0, bottom: 0 };
  const content = (item: FrameItem): FrameItem => {
    if (item.kind === 'rect') return item;
    const r = item.rect;
    const dx = inward(r.x, r.width, frame.width, safe);
    const dy = inward(r.y, r.height, frame.height, safe);
    if (dx === 0 && dy === 0) return item;
    if (dx > 0) moved.left = Math.max(moved.left, dx);
    if (dx < 0) moved.right = Math.max(moved.right, -dx);
    if (dy > 0) moved.top = Math.max(moved.top, dy);
    if (dy < 0) moved.bottom = Math.max(moved.bottom, -dy);
    return { ...item, rect: { ...r, x: r.x + dx, y: r.y + dy } };
  };
  const under = frame.under.map(content);
  const over = frame.over.map(content);

  const panel = (item: FrameItem): FrameItem => {
    if (item.kind !== 'rect') return item;
    const g = gaps(item.rect, frame);
    const touches = (side: Side) => g[side] < TOUCH;
    if (!(['left', 'top', 'right', 'bottom'] as const).some(touches)) return item;
    let { x, y, width, height } = item.rect;
    // Outward into the bleed on the sides it meets...
    if (touches('left')) [x, width] = [x - bleed, width + bleed];
    if (touches('top')) [y, height] = [y - bleed, height + bleed];
    if (touches('right')) width += bleed;
    if (touches('bottom')) height += bleed;
    // ...and inward by as much as the text on that side moved.
    if (touches('right') && !touches('left')) [x, width] = [x - moved.right, width + moved.right];
    if (touches('bottom') && !touches('top'))
      [y, height] = [y - moved.bottom, height + moved.bottom];
    if (touches('left') && !touches('right')) width += moved.left;
    if (touches('top') && !touches('bottom')) height += moved.top;
    return { ...item, rect: { x, y, width, height } };
  };
  return { ...frame, under: under.map(panel), over: over.map(panel) };
}
