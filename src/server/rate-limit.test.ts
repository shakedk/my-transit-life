import { describe, expect, it } from 'vitest';
import { RateLimiter } from './rate-limit';

function clock() {
  let t = 1_000_000;
  return {
    now: () => t,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

describe('RateLimiter', () => {
  it('rejects a bad configuration', () => {
    expect(() => new RateLimiter({ capacity: 0, refillPerSecond: 1 })).toThrow(RangeError);
    expect(() => new RateLimiter({ capacity: 5, refillPerSecond: 0 })).toThrow(RangeError);
    expect(() => new RateLimiter({ capacity: Number.NaN, refillPerSecond: 1 })).toThrow(RangeError);
  });

  it('allows a burst up to the capacity, then refuses with a retry time', () => {
    const c = clock();
    const limiter = new RateLimiter({ capacity: 3, refillPerSecond: 0.5, now: c.now });
    expect([1, 2, 3].map(() => limiter.take('ip').ok)).toEqual([true, true, true]);
    expect(limiter.take('ip')).toEqual({ ok: false, retryAfterSeconds: 2 });
  });

  it('refills over time, never above the capacity', () => {
    const c = clock();
    const limiter = new RateLimiter({ capacity: 2, refillPerSecond: 1, now: c.now });
    limiter.take('ip');
    limiter.take('ip');
    expect(limiter.take('ip').ok).toBe(false);
    c.advance(1000);
    expect(limiter.take('ip').ok).toBe(true);
    expect(limiter.take('ip').ok).toBe(false);
    c.advance(60_000);
    expect(limiter.take('ip').ok).toBe(true);
    expect(limiter.take('ip').ok).toBe(true);
    expect(limiter.take('ip').ok).toBe(false);
  });

  it('keeps one bucket per key', () => {
    const limiter = new RateLimiter({ capacity: 1, refillPerSecond: 1, now: clock().now });
    expect(limiter.take('a').ok).toBe(true);
    expect(limiter.take('a').ok).toBe(false);
    expect(limiter.take('b').ok).toBe(true);
  });

  it('forgets the least recently seen keys when over its byte budget, which refills them', () => {
    const limiter = new RateLimiter({
      capacity: 1,
      refillPerSecond: 0.001,
      maxBytes: 500,
      now: clock().now,
    });
    limiter.take('a');
    for (const key of ['b', 'c', 'd', 'e']) limiter.take(key); // forgets a
    expect(limiter.take('a').ok).toBe(true);
  });

  it('stays bounded under a flood of fresh keys (spoofed addresses)', () => {
    const limiter = new RateLimiter({
      capacity: 5,
      refillPerSecond: 1,
      maxBytes: 64 * 1024,
      now: clock().now,
    });
    for (let i = 0; i < 50_000; i++) limiter.take(`10.${i >> 16}.${(i >> 8) & 255}.${i & 255}`);
    // Each key costs a fixed overhead plus its length: a few hundred buckets fit, not 50,000.
    expect(limiter.available('10.0.0.0')).toBe(5);
  });

  it('takes several tokens at once, or none', () => {
    const c = clock();
    const limiter = new RateLimiter({ capacity: 10, refillPerSecond: 1, now: c.now });
    expect(limiter.take('ip', 6).ok).toBe(true);
    expect(limiter.take('ip', 6)).toEqual({ ok: false, retryAfterSeconds: 2 });
    expect(limiter.available('ip')).toBe(4);
    expect(limiter.retryAfter('ip', 4)).toBe(0);
    expect(limiter.retryAfter('ip', 5)).toBe(1);
  });
});
