// A route's short name on its color, like a line badge on a station sign. For a network's route
// (no color yet, maybe) pass routeBadgeColors(route, index); for a poster route, just its color.

import { readableTextColor } from '@/data/palette';
import type { HexColor } from '@/domain/geo';
import styles from './steps.module.css';

export function RoutePill({
  name,
  color,
  text = readableTextColor(color),
}: {
  name: string;
  color: HexColor;
  /** The text color; by default white or dark ink, whichever reads better on `color`. */
  text?: HexColor;
}) {
  return (
    <span className={styles.pill} style={{ background: color, color: text }}>
      {name || '—'}
    </span>
  );
}
