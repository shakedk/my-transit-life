import { describe, expect, it } from 'vitest';
import { ORIENTATIONS, PAPER_SIZES } from '@/domain/paper';
import { LAYOUT_IDS, type LayoutId } from '@/domain/poster';
import { computeFrame } from '@/poster/compute-frame';
import type { FrameItem, PosterFrame } from '@/poster/layout-spec';
import { tinyPoster } from '@/poster/test-poster';
import { printShopFrame, printShopUnits } from './print-shop';

function frameFor(
  layoutId: LayoutId,
  orientation: 'portrait' | 'landscape',
  paper: (typeof PAPER_SIZES)[number] = 'A4',
) {
  const poster = tinyPoster({ layout: { id: layoutId, paper, orientation } });
  return computeFrame(poster, {
    mapBackground: '#e9e5dc',
    mapAttribution: '© OpenStreetMap contributors',
    layoutId,
  });
}

const items = (f: PosterFrame): FrameItem[] => [...f.under, ...f.over];
const edgeGap = (f: PosterFrame, r: FrameItem['rect']) =>
  Math.min(r.x, r.y, f.width - r.x - r.width, f.height - r.y - r.height);

describe('the print shop’s frame', () => {
  it('is 3 mm in poster units: more units on smaller paper', () => {
    const a4 = printShopUnits('A4', 'portrait');
    expect(a4.safe).toBeCloseTo((3 / 210) * 1000, 6);
    expect(a4.bleed).toBeCloseTo((3 / 210) * 1000, 6);
    expect(printShopUnits('A0', 'portrait').safe).toBeLessThan(a4.safe);
    expect(printShopUnits('A4', 'landscape').safe).toBeCloseTo((3 / 297) * 1000, 6);
  });

  it('keeps every text, badge and legend in the safe area, on every layout and paper', () => {
    for (const id of LAYOUT_IDS) {
      for (const orientation of ORIENTATIONS) {
        for (const paper of PAPER_SIZES) {
          const { safe, bleed } = printShopUnits(paper, orientation);
          const frame = printShopFrame(frameFor(id, orientation, paper), safe, bleed);
          for (const item of items(frame)) {
            if (item.kind === 'rect') continue;
            expect(
              edgeGap(frame, item.rect),
              `${id} ${orientation} ${paper} ${item.id}`,
            ).toBeGreaterThanOrEqual(safe - 1e-9);
          }
        }
      }
    }
  });

  it('leaves layouts that already keep clear of the edge exactly as they are', () => {
    for (const id of ['classic', 'swiss', 'framed'] as const) {
      for (const orientation of ORIENTATIONS) {
        const frame = frameFor(id, orientation);
        const { safe, bleed } = printShopUnits('A4', orientation);
        expect(printShopFrame(frame, safe, bleed)).toEqual(frame);
      }
    }
  });

  it('runs full-bleed’s credit strip into the bleed and keeps the moved credits on it', () => {
    for (const orientation of ORIENTATIONS) {
      const before = frameFor('full-bleed', orientation);
      const { safe, bleed } = printShopUnits('A4', orientation);
      const after = printShopFrame(before, safe, bleed);
      // The panel that meets the poster's edge (items keep their order).
      const index = items(before).findIndex(
        (i) => i.kind === 'rect' && edgeGap(before, i.rect) < 0.5,
      );
      const strip = items(after)[index];
      if (!strip) throw new Error('no strip');
      // Past the trim on the right and the bottom, by the bleed.
      expect(strip.rect.x + strip.rect.width).toBeCloseTo(after.width + bleed, 6);
      expect(strip.rect.y + strip.rect.height).toBeCloseTo(after.height + bleed, 6);
      // The credits are still on it.
      const credits = items(after).find((i) => i.id === 'attribution');
      if (!credits) throw new Error('no credits');
      expect(credits.rect.x).toBeGreaterThanOrEqual(strip.rect.x);
      expect(credits.rect.y).toBeGreaterThanOrEqual(strip.rect.y);
      // The map itself is left to the plan (it runs into the bleed there).
      expect(after.map).toEqual(before.map);
    }
  });
});
