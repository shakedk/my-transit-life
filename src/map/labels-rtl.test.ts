// Automatic label spots by reading direction: left-to-right labels try the right of the line
// first, right-to-left labels (first strong letter Hebrew or Arabic) the left. Both the screen and
// the export place labels with placeLabels, so both follow it.
import { describe, expect, it } from 'vitest';
import type { LonLat } from '@/domain/geo';
import type { StopLabel } from '@/domain/poster';
import { candidateSpots, placeLabel, placeLabels, type CollisionContext } from './labels';
import type { SnappedStop } from './snap';

const label = (text: string): StopLabel => ({
  text,
  visible: true,
  offset: [0, 0],
  anchor: 'start',
});

/** A flat screen: 1 px per 0.0001°, y down, origin at (13.38, 52.53). */
const project = (p: LonLat): [number, number] => [(p[0] - 13.38) * 10000, (52.53 - p[1]) * 10000];

const ctx = (overrides: Partial<CollisionContext> = {}): CollisionContext => ({
  pxPerUnit: 0.5,
  labelSize: 10,
  bearing: 0,
  dotSize: () => 8,
  metersPerPixel: () => 5,
  project,
  measure: (text) => text.length * 6,
  ...overrides,
});

/** A stop on a north-south line (tangent north). */
const snapped = (id: string, center: LonLat, tangent: [number, number] = [0, 1]): SnappedStop => ({
  stopId: id,
  lanes: [{ routeId: 'a', position: center }],
  center,
  tangent,
});

type Side = 'right' | 'left' | 'above' | 'below';

/** Which side of the marker a spot is on (the straight spots only). */
function sideOf(spot: { pixelOffset: [number, number]; anchor: string }): Side {
  const [x, y] = spot.pixelOffset;
  if (Math.abs(x) > Math.abs(y)) return x > 0 ? 'right' : 'left';
  return y < 0 ? 'above' : 'below';
}

const order = (spots: { pixelOffset: [number, number]; anchor: string }[]): Side[] =>
  spots.slice(0, 4).map(sideOf);

describe('automatic label order by reading direction', () => {
  const stop = snapped('s', [13.39, 52.52]);

  it('left-to-right labels: right, left, above, below, right corners first', () => {
    const spots = candidateSpots(stop, ctx());
    expect(order(spots)).toEqual(['right', 'left', 'above', 'below']);
    expect(spots[0]?.anchor).toBe('start');
    expect(spots[1]?.anchor).toBe('end');
    expect(spots[4]?.pixelOffset[0]).toBeGreaterThan(0);
  });

  it('right-to-left labels: left, right, above, below, left corners first', () => {
    const spots = candidateSpots(stop, ctx(), true);
    expect(order(spots)).toEqual(['left', 'right', 'above', 'below']);
    // The left spot ends beside the dot (where Hebrew starts reading); the right one starts there.
    expect(spots[0]?.anchor).toBe('end');
    expect(spots[0]?.pixelOffset[0]).toBeLessThan(-4);
    expect(spots[1]?.anchor).toBe('start');
    expect(spots[4]?.pixelOffset[0]).toBeLessThan(0);
    expect(spots).toHaveLength(candidateSpots(stop, ctx()).length);
  });

  it('a level line still starts above, then the sides in reading order', () => {
    const level = snapped('s', [13.39, 52.52], [1, 0]);
    const ltr = candidateSpots(level, ctx());
    const rtl = candidateSpots(level, ctx(), true);
    expect(ltr[0]?.anchor).toBe('middle');
    expect(rtl[0]).toEqual(ltr[0]);
    expect(rtl[1]).toEqual(ltr[1]);
    expect([rtl[2], rtl[3]]).toEqual([ltr[3], ltr[2]]);
  });

  /** The automatic label of `stop` with this text. */
  const at = (text: string) => placeLabel({ id: 's', label: label(text) }, stop, ctx());

  it('reads the direction from the first strong letter', () => {
    expect(at('שלום')?.anchor).toBe('end');
    expect(at('10-בת ים')?.anchor).toBe('end');
    expect(at('עזריאלי Azrieli')?.anchor).toBe('end');
    expect(at('Tel Aviv תל אביב')?.anchor).toBe('start');
    expect(at('S+U Alexanderplatz')?.anchor).toBe('start');
    expect(at('10')?.anchor).toBe('start');
  });

  it('placeLabels puts Hebrew left and English right of the same line', () => {
    const stops = [
      { id: 'he', label: label('תחנה מרכזית'), routeIds: ['a'] },
      { id: 'en', label: label('Central'), routeIds: ['a'] },
    ];
    const byId = new Map([
      ['he', snapped('he', [13.39, 52.52])],
      ['en', snapped('en', [13.39, 52.51])],
    ]);
    const { labels, hidden } = placeLabels(
      stops,
      byId,
      ctx({ bounds: { width: 400, height: 400 } }),
    );
    expect(hidden).toBe(0);
    const he = labels.find((l) => l.stopId === 'he');
    const en = labels.find((l) => l.stopId === 'en');
    expect(he?.anchor).toBe('end');
    expect(he?.pixelOffset[0]).toBeLessThan(0);
    expect(en?.anchor).toBe('start');
    expect(en?.pixelOffset[0]).toBeGreaterThan(0);
  });

  it('a Hebrew label with no room on the left goes right', () => {
    // 10 px from the map's left edge: the left spot would leave the map.
    const near = snapped('he', [13.381, 52.52]);
    const { labels } = placeLabels(
      [{ id: 'he', label: label('תחנה מרכזית'), routeIds: ['a'] }],
      new Map([['he', near]]),
      ctx({ bounds: { width: 400, height: 400 } }),
    );
    expect(labels[0]?.anchor).toBe('start');
    expect(labels[0]?.pixelOffset[0]).toBeGreaterThan(0);
  });

  it('hand-placed labels keep their own anchor whatever the script', () => {
    const placed = placeLabel(
      { id: 's', label: { ...label('שלום'), offset: [20, 0], anchor: 'start' } },
      stop,
      ctx(),
    );
    expect(placed?.anchor).toBe('start');
    expect(placed?.auto).toBe(false);
  });
});
