import { describe, expect, it } from 'vitest';
import {
  contrast,
  desaturate,
  formatColor,
  hexToDeck,
  isDark,
  mix,
  parseColor,
  readableOn,
} from './color';

describe('parseColor', () => {
  it.each(['', 'red', '#12', '#12345', '#gggggg', 'rgb(1,2)', 'rgb(a,b,c)', 'hsl()', 'url(x)'])(
    'rejects %j',
    (input) => {
      expect(parseColor(input)).toBeNull();
    },
  );

  it('reads hex in every length', () => {
    expect(parseColor('#fff')).toEqual({ r: 255, g: 255, b: 255, a: 1 });
    expect(parseColor('#1A2b3C')).toEqual({ r: 26, g: 43, b: 60, a: 1 });
    expect(parseColor('#00000080')?.a).toBeCloseTo(128 / 255);
  });

  it('reads rgb(), rgba() and hsl() the way the basemap styles write them', () => {
    expect(parseColor('rgb(242,243,240)')).toEqual({ r: 242, g: 243, b: 240, a: 1 });
    expect(parseColor('rgb(27 ,27 ,29)')).toEqual({ r: 27, g: 27, b: 29, a: 1 });
    expect(parseColor('rgba(255, 255, 255, 0.7)')).toEqual({ r: 255, g: 255, b: 255, a: 0.7 });
    expect(parseColor('hsl(0,0%,50%)')).toEqual({ r: 128, g: 128, b: 128, a: 1 });
    expect(parseColor('hsla(0,0%,85%,0.69)')?.a).toBeCloseTo(0.69);
    expect(parseColor('hsl(120, 100%, 25%)')).toEqual({ r: 0, g: 128, b: 0, a: 1 });
  });

  it('clamps out-of-range channels', () => {
    expect(parseColor('rgb(300,-5,10)')).toEqual({ r: 255, g: 0, b: 10, a: 1 });
  });
});

describe('formatting and mixing', () => {
  it('round-trips opaque colors as hex and translucent ones as rgba()', () => {
    expect(formatColor({ r: 26, g: 43, b: 60, a: 1 })).toBe('#1a2b3c');
    expect(formatColor({ r: 0, g: 0, b: 0, a: 0.5 })).toBe('rgba(0, 0, 0, 0.5)');
  });

  it('mixes and desaturates', () => {
    const red = { r: 255, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(mix(red, white, 0.5)).toEqual({ r: 255, g: 127.5, b: 127.5, a: 1 });
    const gray = desaturate(red, 1);
    expect(gray.r).toBeCloseTo(gray.g);
    expect(gray.g).toBeCloseTo(gray.b);
  });

  it('turns a poster color into deck.gl form, gray for garbage', () => {
    expect(hexToDeck('#d7263d')).toEqual([215, 38, 61, 255]);
    expect(hexToDeck('nope', 10)).toEqual([128, 128, 128, 10]);
  });
});

describe('readable text', () => {
  it('measures WCAG contrast', () => {
    const black = { r: 0, g: 0, b: 0, a: 1 };
    const white = { r: 255, g: 255, b: 255, a: 1 };
    expect(contrast(black, white)).toBeCloseTo(21);
    expect(contrast(white, white)).toBeCloseTo(1);
  });

  it('picks white on dark route colors and ink on light ones', () => {
    expect(readableOn('#224f86', ['#ffffff', '#1d1d1b'], 3)).toBe('#ffffff');
    expect(readableOn('#f0d722', ['#ffffff', '#1d1d1b'], 3)).toBe('#1d1d1b');
  });

  it('falls back to the best candidate when none reaches the target', () => {
    expect(readableOn('#808080', ['#909090', '#000000'], 21)).toBe('#000000');
    expect(readableOn('not a color', ['#123456'])).toBe('#123456');
  });

  it('tells dark backgrounds from light ones', () => {
    expect(isDark('#0c0c0c')).toBe(true);
    expect(isDark('#f2f3f0')).toBe(false);
    expect(isDark('bad')).toBe(false);
  });
});
