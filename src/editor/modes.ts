// Display names and icons for route modes (the Place step's mode rows, the Lines step's tabs).
// Their order is the domain's MODE_ORDER (src/domain/network.ts).

import type { RouteMode } from '@/domain/network';
import type { IconName } from './ui/Icon';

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

export const MODE_ICONS: Readonly<Record<RouteMode, IconName>> = {
  subway: 'metro',
  rail: 'train',
  monorail: 'train',
  tram: 'tram',
  'cable-tram': 'tram',
  bus: 'bus',
  trolleybus: 'bus',
  coach: 'bus',
  ferry: 'ferry',
  funicular: 'route',
  'aerial-lift': 'route',
  other: 'route',
};
