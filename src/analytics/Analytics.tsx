'use client';
// Turns analytics on for this tab when the server has a PostHog key (the root layout says so),
// counts page views, and starts the editor's poster events. Renders nothing.

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import type { AnalyticsEvent } from './events';
import { enableAnalytics, track } from './track';

type Page = Extract<AnalyticsEvent, { name: 'page_view' }>['props']['page'];

/** The kind of page at a path: never the path itself (an order page's path is its key). */
export function pageOf(path: string): Page {
  if (path === '/') return 'home';
  if (path === '/editor' || path.startsWith('/editor/')) return 'editor';
  if (path.startsWith('/order/')) return 'order';
  if (['/terms', '/privacy', '/credits'].includes(path)) return 'legal';
  return 'other';
}

export function Analytics({ enabled }: { enabled: boolean }) {
  const path = usePathname();
  useEffect(() => {
    if (!enabled) return;
    enableAnalytics();
    void import('./editor-events').then((m) => m.watchEditor());
  }, [enabled]);
  useEffect(() => {
    if (enabled) track({ name: 'page_view', props: { page: pageOf(path) } });
  }, [enabled, path]);
  return null;
}
