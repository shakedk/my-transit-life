// Runs in real Chromium (Vitest browser mode): every poster font in the list really loads.
import { describe, expect, it } from 'vitest';
import { FONT_IDS, FONTS } from '@/domain/fonts';
import '@/fonts/load-fonts';

describe('poster fonts', () => {
  it.each(FONT_IDS.map((id) => [id]))('%s loads in the browser', async (id) => {
    const family = FONTS[id].family.split(',')[0] ?? '';
    const faces = await document.fonts.load(`700 32px ${family}`, 'Transit Life');
    expect(faces.length).toBeGreaterThan(0);
  });

  it('reports an unknown family as not loaded', async () => {
    const faces = await document.fonts.load("32px 'No Such Font'", 'x');
    expect(faces).toEqual([]);
  });
});
