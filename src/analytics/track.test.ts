import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AnalyticsBatch } from './events';
import type { AnalyticsSink } from './track';
import { MAX_BATCH } from './events';
import { enableAnalytics, flushAnalytics, resetAnalytics, track, trackingRefused } from './track';

const view = { name: 'page_view', props: { page: 'home' } } as const;

function stubBrowser(nav: Record<string, unknown> = {}) {
  vi.stubGlobal('navigator', nav);
  vi.stubGlobal('document', {
    visibilityState: 'visible',
    addEventListener: vi.fn<() => void>(),
    removeEventListener: vi.fn<() => void>(),
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  stubBrowser();
});
afterEach(() => {
  resetAnalytics();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('track', () => {
  it('does nothing until analytics is on', () => {
    const sink = vi.fn<AnalyticsSink>();
    track(view);
    enableAnalytics(sink);
    flushAnalytics();
    expect(sink).not.toHaveBeenCalled();
  });

  it('sends batches under one random visit id, every few seconds or when full', () => {
    const batches: AnalyticsBatch[] = [];
    enableAnalytics((batch) => batches.push(batch));
    track(view);
    expect(batches).toHaveLength(0);
    vi.advanceTimersByTime(5000);
    expect(batches).toHaveLength(1);
    for (let i = 0; i < MAX_BATCH; i++) track(view);
    expect(batches).toHaveLength(2);
    expect(batches[1]?.events).toHaveLength(MAX_BATCH);
    expect(batches[0]?.visit).toMatch(/^[0-9a-f-]{36}$/u);
    expect(batches[1]?.visit).toBe(batches[0]?.visit);
  });

  it('respects Do Not Track and Global Privacy Control', () => {
    expect(trackingRefused({ doNotTrack: '1' })).toBe(true);
    expect(trackingRefused({ globalPrivacyControl: true })).toBe(true);
    expect(trackingRefused({ doNotTrack: '0' })).toBe(false);
    stubBrowser({ globalPrivacyControl: true });
    const sink = vi.fn<AnalyticsSink>();
    enableAnalytics(sink);
    track(view);
    flushAnalytics();
    expect(sink).not.toHaveBeenCalled();
  });
});
