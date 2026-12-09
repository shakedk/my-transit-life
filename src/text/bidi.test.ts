import { describe, expect, it } from 'vitest';
import { hasRtl, isRtlText, toVisualOrder, visualOrderCacheSize } from './bidi';

describe('toVisualOrder', () => {
  it('leaves empty and left-to-right text as it is', () => {
    for (const text of ['', ' ', 'S+U Alexanderplatz', 'Berlin Hbf (tief)', '10-12', 'Zoo → Ost']) {
      expect(toVisualOrder(text)).toBe(text);
      expect(hasRtl(text)).toBe(false);
    }
  });

  it('returns left-to-right text itself, without caching it (the fast path)', () => {
    const before = visualOrderCacheSize();
    const text = 'Mehringdamm (U6)';
    expect(toVisualOrder(text)).toBe(text);
    expect(visualOrderCacheSize()).toBe(before);
  });

  it('reverses pure Hebrew', () => {
    expect(toVisualOrder('שלום')).toBe('םולש');
    expect(toVisualOrder('דרך בגין')).toBe('ןיגב ךרד');
  });

  it('keeps numbers left to right inside Hebrew', () => {
    // Read right to left on screen: "10-", "בת", "ים".
    expect(toVisualOrder('10-בת ים')).toBe('םי תב-10');
    expect(toVisualOrder('קו 189')).toBe('189 וק');
    expect(toVisualOrder('רציף 2, קומה 6')).toBe('6 המוק ,2 ףיצר');
  });

  it('keeps Latin words left to right beside Hebrew', () => {
    // A Latin first word makes the line left to right: the Hebrew run flips in place.
    expect(toVisualOrder('Tel Aviv תל אביב')).toBe('Tel Aviv ביבא לת');
    // A Hebrew first word makes it right to left: the Latin word moves to the left end.
    expect(toVisualOrder('עזריאלי Azrieli')).toBe('Azrieli ילאירזע');
  });

  it('mirrors brackets and keeps quotes and punctuation in place', () => {
    expect(toVisualOrder('תחנה (מרכזית)')).toBe('(תיזכרמ) הנחת');
    expect(toVisualOrder('קו 10 (לילה)')).toBe('(הליל) 10 וק');
    expect(toVisualOrder('ת.רק"ל הקוממיות/דרך בגין')).toBe('ןיגב ךרד/תויממוקה ל"קר.ת');
    expect(toVisualOrder('"הבימה"')).toBe('"המיבה"');
    expect(toVisualOrder('[א]')).toBe('[א]');
  });

  it('keeps a letter with its marks and surrogate pairs whole', () => {
    // Shalom with niqqud: shin + qamats + shin dot, lamed, vav + holam, final mem.
    const niqqud = 'ש\u05B8\u05C1לו\u05B9ם';
    expect(toVisualOrder(niqqud)).toBe('םו\u05B9לש\u05B8\u05C1');
    expect(toVisualOrder('תחנה 🚌')).toBe('🚌 הנחת');
  });

  it('drops bidi controls once they have done their job', () => {
    // An RLM at the end keeps the trailing "!" with the Hebrew.
    expect(toVisualOrder('שלום!\u200F')).toBe('!םולש');
    expect(toVisualOrder('\u2067אב\u2069 C')).toBe('בא C');
  });

  it('reorders each line on its own', () => {
    expect(toVisualOrder('תחנה\nStation')).toBe('הנחת\nStation');
  });

  it('handles Arabic order (shaping is out of scope)', () => {
    expect(hasRtl('محطة')).toBe(true);
    expect(toVisualOrder('محطة 5')).toBe('5 ةطحم');
  });

  it('remembers results and stays bounded', () => {
    const text = 'תחנת בדיקה';
    const first = toVisualOrder(text);
    expect(toVisualOrder(text)).toBe(first);
    for (let i = 0; i < 2500; i += 1) toVisualOrder(`תחנה ${i}`);
    expect(visualOrderCacheSize()).toBeLessThanOrEqual(2000);
    expect(toVisualOrder(text)).toBe(first);
  });
});

describe('isRtlText', () => {
  it('follows the first strong letter, like dir="auto"', () => {
    expect(isRtlText('שלום')).toBe(true);
    expect(isRtlText('10-בת ים')).toBe(true);
    expect(isRtlText('עזריאלי Azrieli')).toBe(true);
    expect(isRtlText('محطة 5')).toBe(true);
    expect(isRtlText('Tel Aviv תל אביב')).toBe(false);
    expect(isRtlText('S+U Alexanderplatz')).toBe(false);
    expect(isRtlText('10')).toBe(false);
    expect(isRtlText('')).toBe(false);
  });
});
