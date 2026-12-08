// A route's short name on its color, like a line badge on a station sign.

import type { HexColor } from '@/domain/geo';
import { readableOn } from '../palettes';
import styles from './steps.module.css';

export function RoutePill({ name, color }: { name: string; color: HexColor | null }) {
  const background = color ?? '#e5e2da';
  return (
    <span
      className={styles.pill}
      style={{ background, color: color ? readableOn(color) : '#1b1b19' }}
    >
      {name || '—'}
    </span>
  );
}
