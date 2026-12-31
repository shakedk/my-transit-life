// Poster events, read from the editor's store instead of from each button: a line added or
// removed, a Look applied, a map style picked. Only changes to the same poster count (opening
// another poster is not an edit). Loaded only when analytics is on.

import type { Poster } from '@/domain/poster';
import { currentLook } from '@/editor/actions';
import { useEditorStore } from '@/editor/store';
import type { AnalyticsEvent } from './events';
import { track } from './track';

const styleOf = (poster: Poster) =>
  poster.basemap.kind === 'plain' ? 'plain' : poster.basemap.style;

/** The events between two states of one poster (none for another poster). */
export function posterEvents(before: Poster, after: Poster): AnalyticsEvent[] {
  if (before.id !== after.id) return [];
  const events: AnalyticsEvent[] = [];
  const had = new Set(before.routes.map((r) => r.id));
  const has = new Set(after.routes.map((r) => r.id));
  for (const route of after.routes) {
    if (had.has(route.id)) continue;
    events.push({
      name: 'line_added',
      props: { mode: route.mode, system: route.networkId, lines: after.routes.length },
    });
  }
  for (const route of before.routes) {
    if (!has.has(route.id)) events.push({ name: 'line_removed', props: { mode: route.mode } });
  }
  if (styleOf(before) !== styleOf(after)) {
    events.push({ name: 'map_style_selected', props: { style: styleOf(after) } });
  }
  const look = currentLook(after);
  if (look && look.id !== currentLook(before)?.id) {
    events.push({ name: 'look_applied', props: { look: look.id } });
  }
  return events;
}

let watching = false;

/** Starts tracking poster edits (once). */
export function watchEditor(): void {
  if (watching) return;
  watching = true;
  useEditorStore.subscribe((state, previous) => {
    if (state.poster === previous.poster) return;
    for (const event of posterEvents(previous.poster, state.poster)) track(event);
  });
}
