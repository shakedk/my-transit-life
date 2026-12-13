import { describe, expect, it } from 'vitest';
import { devPagesEnabled } from './dev-pages';

describe('devPagesEnabled', () => {
  it('is off in production unless the flag turns it on', () => {
    expect(devPagesEnabled({ NODE_ENV: 'production' })).toBe(false);
    expect(devPagesEnabled({ NODE_ENV: 'production', TRANSIT_LIFE_DEV_PAGES: '1' })).toBe(true);
    // Anything but "1" leaves production off.
    for (const flag of ['', 'true', 'yes', '01', ' 1']) {
      expect(devPagesEnabled({ NODE_ENV: 'production', TRANSIT_LIFE_DEV_PAGES: flag })).toBe(false);
    }
  });

  it('is on in development and tests unless the flag turns it off', () => {
    expect(devPagesEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(devPagesEnabled({ NODE_ENV: 'test' })).toBe(true);
    expect(devPagesEnabled({})).toBe(true);
    expect(devPagesEnabled({ NODE_ENV: 'development', TRANSIT_LIFE_DEV_PAGES: '0' })).toBe(false);
  });
});
