import { describe, expect, it } from 'vitest';
import { computeFrame } from './compute-frame';
import {
  displayText,
  fitFrame,
  fitLegend,
  fitText,
  graphemes,
  lineTop,
  wrapText,
  type Measure,
} from './fit-frame';
import type { LegendEntry, TextStyle } from './layout-spec';
import { LAYOUT_IDS } from '@/domain/poster';
import { tinyPoster } from './test-poster';

/** A monospace font: every character is half the size wide. */
const mono: Measure = (text, font) => graphemes(text).length * font.size * (0.5 + font.tracking);

const style = (overrides: Partial<TextStyle> = {}): TextStyle => ({
  fontId: 'inter',
  family: 'Inter',
  weight: 400,
  size: 20,
  minSize: 10,
  maxLines: 2,
  lineHeight: 1,
  tracking: 0,
  uppercase: false,
  align: 'left',
  valign: 'top',
  color: '#000000',
  opacity: 1,
  ...overrides,
});

describe('wrapText', () => {
  const font = { family: 'x', weight: 400, size: 10, tracking: 0 };

  it('returns nothing for empty text and keeps short text whole', () => {
    expect(wrapText('', 100, font, mono)).toEqual([]);
    expect(wrapText('  ', 100, font, mono)).toEqual([]);
    expect(wrapText('one two', 100, font, mono)).toEqual(['one two']);
  });

  it('wraps at spaces and breaks a word that cannot fit', () => {
    expect(wrapText('aaa bbb ccc', 30, font, mono)).toEqual(['aaa', 'bbb', 'ccc']);
    expect(wrapText('abcdefghij', 20, font, mono)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('never breaks at a no-break space, and keeps explicit newlines', () => {
    expect(wrapText('a b c', 15, font, mono)).toEqual(['a', 'b c']);
    expect(wrapText('one\ntwo', 1000, font, mono)).toEqual(['one', 'two']);
  });

  it('keeps accented letters and emoji whole', () => {
    expect(graphemes('Schöne 👍🏽')).toHaveLength(8);
  });
});

describe('fitText', () => {
  it('keeps the largest size when the text fits', () => {
    expect(fitText('Hi', style(), { width: 200, height: 40 }, mono)).toEqual({
      size: 20,
      lines: ['Hi'],
    });
  });

  it('shrinks until the text fits its lines and height', () => {
    const fitted = fitText(
      'Berlin Metrotram',
      style({ maxLines: 1 }),
      { width: 100, height: 40 },
      mono,
    );
    expect(fitted.lines).toEqual(['Berlin Metrotram']);
    expect(fitted.size).toBeLessThan(20);
    expect(
      mono('Berlin Metrotram', { family: '', weight: 400, size: fitted.size, tracking: 0 }),
    ).toBeLessThanOrEqual(100);
  });

  it('cuts with an ellipsis when even the smallest size overflows', () => {
    const fitted = fitText(
      'one two three four five six',
      style({ maxLines: 1, minSize: 10 }),
      { width: 40, height: 10 },
      mono,
    );
    expect(fitted.size).toBe(10);
    expect(fitted.lines).toHaveLength(1);
    expect(fitted.lines[0]?.endsWith('…')).toBe(true);
  });

  it('never cuts whole text: more lines, then smaller than the minimum', () => {
    const credit = 'Data: one two three four five six seven eight. Check the data license.';
    const box = { width: 40, height: 10 };
    const fitted = fitText(credit, style({ maxLines: 1, minSize: 10 }), box, mono, {
      whole: true,
    });
    expect(fitted.lines.join(' ')).toBe(credit);
    expect(fitted.lines.some((line) => line.includes('…'))).toBe(false);
    expect(fitted.size).toBeLessThan(10);
    expect(fitted.lines.length * fitted.size).toBeLessThanOrEqual(box.height * 1.001);
    for (const line of fitted.lines) {
      expect(
        mono(line, { family: '', weight: 400, size: fitted.size, tracking: 0 }),
      ).toBeLessThanOrEqual(box.width);
    }
    // Text that fits keeps the usual sizes.
    expect(fitText('Hi', style(), { width: 200, height: 40 }, mono, { whole: true })).toEqual({
      size: 20,
      lines: ['Hi'],
    });
  });

  it('prints a 500-character credit whole in every layout and paper', () => {
    const credit = `${'Data: Operator, CC BY 4.0. '.repeat(16)}Check the data license before printing: https://www.transit.land/operators/o-abc-operator`;
    for (const layout of LAYOUT_IDS) {
      for (const orientation of ['portrait', 'landscape'] as const) {
        const poster = tinyPoster();
        const doc = {
          ...poster,
          layout: { ...poster.layout, id: layout, orientation },
          network: poster.network ? { ...poster.network, attribution: credit } : poster.network,
        };
        const fitted = fitFrame(
          computeFrame(doc, { mapBackground: '#ffffff', mapAttribution: null }),
          mono,
        );
        const item = [...fitted.under, ...fitted.over].find((i) => i.id === 'attribution');
        if (!item || item.kind !== 'text') throw new Error(`no credit in ${layout}`);
        const printed = item.fitted.lines.join(' ');
        expect(`${layout}: ${printed}`).toContain(
          'https://www.transit.land/operators/o-abc-operator',
        );
        expect(`${layout}: ${printed}`).not.toContain('…');
      }
    }
  });

  it('uppercases when the style says so', () => {
    expect(
      fitText('Mixed', style({ uppercase: true }), { width: 500, height: 50 }, mono).lines,
    ).toEqual(['MIXED']);
    expect(displayText('ß', { uppercase: true })).toBe('SS');
  });

  it('places line boxes by vertical alignment', () => {
    const fitted = { size: 10, lines: ['a', 'b'] };
    const rect = { x: 0, y: 100, width: 50, height: 50 };
    expect(lineTop(rect, fitted, { lineHeight: 1, valign: 'top' }, 1)).toBe(110);
    expect(lineTop(rect, fitted, { lineHeight: 1, valign: 'bottom' }, 0)).toBe(130);
    expect(lineTop(rect, fitted, { lineHeight: 1, valign: 'middle' }, 0)).toBe(115);
  });
});

const entry = (label: string, detail = ''): LegendEntry => ({
  routeId: label,
  color: '#ff0000',
  onColor: '#ffffff',
  label,
  detail,
});

describe('fitLegend', () => {
  it('flows entries into rows inside the box', () => {
    const entries = ['U1', 'U2', 'U3', 'U4', 'U5', 'U6'].map((l) => entry(l));
    const rect = { x: 0, y: 0, width: 200, height: 100 };
    const fitted = fitLegend(entries, rect, 'line', 'left', style({ size: 14, minSize: 8 }), mono);
    expect(fitted.entries).toHaveLength(6);
    expect(fitted.more).toBeNull();
    for (const e of fitted.entries) {
      expect(e.rect.x).toBeGreaterThanOrEqual(0);
      expect(e.rect.x + e.rect.width).toBeLessThanOrEqual(200.01);
      expect(e.rect.y + e.rect.height).toBeLessThanOrEqual(100.01);
    }
    expect(new Set(fitted.entries.map((e) => e.rect.y)).size).toBeGreaterThan(1);
  });

  it('puts short names in badges and long ones after a line swatch', () => {
    const fitted = fitLegend(
      [entry('U2'), entry('Hammersmith')],
      { x: 0, y: 0, width: 500, height: 40 },
      'badge',
      'left',
      style(),
      mono,
    );
    expect(fitted.entries[0]?.swatch.shape).toBe('badge');
    expect(fitted.entries[0]?.badgeText?.value).toBe('U2');
    expect(fitted.entries[1]?.swatch.shape).toBe('line');
    expect(fitted.entries[1]?.text?.value).toBe('Hammersmith');
  });

  it('centers rows', () => {
    const fitted = fitLegend(
      [entry('A')],
      { x: 0, y: 0, width: 400, height: 40 },
      'dot',
      'center',
      style(),
      mono,
    );
    const e = fitted.entries[0];
    expect(e && e.rect.x + e.rect.width / 2).toBeCloseTo(200, 0);
  });

  it('says how many routes did not fit', () => {
    const entries = Array.from({ length: 30 }, (_, i) => entry(`Line ${i}`, 'a long name here'));
    const fitted = fitLegend(
      entries,
      { x: 0, y: 0, width: 150, height: 20 },
      'line',
      'left',
      style({ size: 10, minSize: 9 }),
      mono,
    );
    expect(fitted.entries.length).toBeLessThan(30);
    expect(fitted.more?.value).toBe(`+${30 - fitted.entries.length} more`);
  });

  it('handles no entries', () => {
    expect(
      fitLegend([], { x: 0, y: 0, width: 100, height: 20 }, 'line', 'left', style(), mono).entries,
    ).toEqual([]);
  });
});

describe('fitFrame', () => {
  it('fits every text item of a real layout', () => {
    const frame = computeFrame(tinyPoster(), {
      mapBackground: '#fff',
      mapAttribution: 'Map: x',
      layoutId: 'swiss',
    });
    const fitted = fitFrame(frame, mono);
    const texts = [...fitted.under, ...fitted.over].flatMap((item) =>
      item.kind === 'text' || item.kind === 'badge' ? [item] : [],
    );
    expect(texts.length).toBeGreaterThan(3);
    for (const item of texts) {
      expect(item.fitted.lines.length).toBeGreaterThan(0);
      expect(item.fitted.lines.length).toBeLessThanOrEqual(item.style.maxLines);
    }
  });
});
