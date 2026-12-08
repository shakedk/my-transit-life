// Display names for route modes (the type chips in the routes list).

import type { RouteMode } from '@/domain/network';

export const MODE_LABELS: Readonly<Record<RouteMode, string>> = {
  subway: 'Metro',
  rail: 'Rail',
  tram: 'Tram',
  bus: 'Bus',
  trolleybus: 'Trolleybus',
  coach: 'Coach',
  ferry: 'Ferry',
  'cable-tram': 'Cable tram',
  'aerial-lift': 'Aerial lift',
  funicular: 'Funicular',
  monorail: 'Monorail',
  other: 'Other',
};

/** Chip order: the big modes first. */
export const MODE_ORDER: readonly RouteMode[] = [
  'subway',
  'rail',
  'tram',
  'bus',
  'trolleybus',
  'ferry',
  'coach',
  'monorail',
  'cable-tram',
  'funicular',
  'aerial-lift',
  'other',
];
