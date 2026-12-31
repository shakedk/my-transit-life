// A network route's name and detail line in a list: "Mode · city", or "System · city" when the
// list already says the mode (the Lines step's tabs). Text from the feed may be Hebrew or
// Arabic: each piece takes its own direction (dir="auto"). The name wraps in full; the detail
// line is cut with an ellipsis at the end of its own reading direction.

import type { RouteSummary } from '@/domain/network';
import { MODE_LABELS } from '../modes';
import { routeCity, routeTitle, titleIsMode } from '../route-text';
import { cx } from '../ui/controls';
import styles from './steps.module.css';

export function RouteText({
  route,
  system,
}: {
  route: RouteSummary;
  /** The system's name, shown instead of the mode. */
  system?: string | undefined;
}) {
  const city = routeCity(route);
  const lead = system ?? (titleIsMode(route) ? null : MODE_LABELS[route.mode]);
  return (
    <span className={styles.rowText}>
      <span className={styles.rowTitle} dir="auto">
        {routeTitle(route)}
      </span>
      {lead || city ? (
        <span className={cx(styles.rowDetail, styles.rowDetailLine)}>
          {lead ? (
            <span className={styles.rowDetailMode} dir={system ? 'auto' : undefined}>
              {lead}
            </span>
          ) : null}
          {lead && city ? <span aria-hidden="true">·</span> : null}
          {city ? (
            <span className={styles.truncate} dir="auto" data-testid="route-city">
              {city}
            </span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
