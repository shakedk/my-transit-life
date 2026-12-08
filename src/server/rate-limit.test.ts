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

  it('forgets the least recently seen keys when full, which refills them', () => {
    const limiter = new RateLimiter({
      capacity: 1,
      refillPerSecond: 0.001,
      maxKeys: 2,
      now: clock().now,
    });
    limiter.take('a');
    limiter.take('b');
    limiter.take('c'); // forgets a
    expect(limiter.take('a').ok).toBe(true);
  });
});
