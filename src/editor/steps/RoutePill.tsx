// A route's short name on its color, like a line badge on a station sign. For a network's route
// pass listBadgeColors(route, …) (route-colors.ts); for a poster route, just its color. Without
// a color (a route with no feed color, not on the poster yet) it is a quiet outlined badge.

import { readableTextColor } from '@/data/palette';
import type { HexColor } from '@/domain/geo';
import { cx } from '../ui/controls';
import styles from './steps.module.css';

export function RoutePill({
  name,
  color,
  text = color ? readableTextColor(color) : undefined,
}: {
  name: string;
  color: HexColor | null;
  /** The text color; by default white or dark ink, whichever reads better on `color`. */
  text?: HexColor | undefined;
}) {
  return (
    <span
      className={cx(styles.pill, !color && styles.pillAuto)}
      style={color ? { background: color, color: text } : undefined}
    >
      {name || '—'}
    </span>
  );
}
