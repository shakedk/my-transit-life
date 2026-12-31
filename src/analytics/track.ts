// track(event): the browser side of analytics (docs/v2/ANALYTICS.md). Nothing is sent until
// enableAnalytics() (the root layout calls it only when the server has a PostHog key), and
// nothing ever when the browser asks not to be tracked (Do Not Track, Global Privacy Control).
// Events wait in memory and go to our own /api/events in small batches: every few seconds, and
// when the page is hidden. The visit id is random and lives only in this tab's memory: no
// cookie, no storage, a new one on every page load.

import { MAX_BATCH, type AnalyticsBatch, type AnalyticsEvent } from './events';

/** Where batches go (the network in the app; a fake in tests). */
export type AnalyticsSink = (batch: AnalyticsBatch, leaving: boolean) => void;

const FLUSH_MS = 5000;
/** Events kept while waiting; older ones are dropped beyond this. */
const MAX_QUEUE = 100;

let sink: AnalyticsSink | null = null;
let visit: string | null = null;
let queue: AnalyticsBatch['events'] = [];
let timer: ReturnType<typeof setTimeout> | null = null;

/** True when the browser asks sites not to track it. */
export function trackingRefused(
  nav: Partial<Navigator> & { globalPrivacyControl?: boolean },
): boolean {
  return nav.doNotTrack === '1' || nav.globalPrivacyControl === true;
}

/** Sends to /api/events: sendBeacon when the page is going away, else a keepalive fetch. */
export const networkSink: AnalyticsSink = (batch, leaving) => {
  const body = JSON.stringify(batch);
  if (
    leaving &&
    navigator.sendBeacon(
      new URL('/api/events', location.href),
      new Blob([body], { type: 'application/json' }),
    )
  ) {
    return;
  }
  void fetch('/api/events', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => undefined);
};

function flush(leaving = false): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!sink || !visit) return;
  while (queue.length > 0) {
    sink({ visit, events: queue.slice(0, MAX_BATCH) }, leaving);
    queue = queue.slice(MAX_BATCH);
  }
}

const onHidden = () => {
  if (document.visibilityState === 'hidden') flush(true);
};

/** Starts sending (once). Does nothing when the browser refuses tracking. */
export function enableAnalytics(to: AnalyticsSink = networkSink): void {
  if (sink || trackingRefused(navigator)) return;
  sink = to;
  visit = crypto.randomUUID();
  document.addEventListener('visibilitychange', onHidden);
  if (queue.length > 0) timer = setTimeout(() => flush(), FLUSH_MS);
}

/** Notes an event; it is sent with the next batch. A no-op while analytics is off. */
export function track(event: AnalyticsEvent): void {
  if (!sink) return;
  queue.push({ event, at: new Date().toISOString() });
  if (queue.length > MAX_QUEUE) queue = queue.slice(-MAX_QUEUE);
  if (queue.length >= MAX_BATCH) flush();
  else timer ??= setTimeout(() => flush(), FLUSH_MS);
}

/** Sends what is waiting now (tests). */
export function flushAnalytics(): void {
  flush();
}

/** Back to off, with nothing waiting (tests). */
export function resetAnalytics(): void {
  if (timer) clearTimeout(timer);
  if (typeof document !== 'undefined') document.removeEventListener('visibilitychange', onHidden);
  sink = null;
  visit = null;
  queue = [];
  timer = null;
}
