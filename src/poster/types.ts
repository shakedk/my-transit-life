// Types shared by PosterView, the map and the stickers layer (PosterView re-exports them).

import type { LonLat } from '@/domain/geo';
import type { PosterView as MapView, Sticker, StopLabel } from '@/domain/poster';
import type { LaneSnapshot } from '@/map/lanes';

/** Something on the poster the user can select (and drag). */
export type PosterSelection =
  | { kind: 'route'; id: string }
  | { kind: 'stop'; id: string }
  | { kind: 'label'; id: string }
  | { kind: 'sticker'; id: string };

/** What the map reports about itself (for status lines, tests and the export). */
export interface MapStatus {
  /** `ready`: the background and the routes are drawn for the current view. */
  state: 'loading' | 'ready' | 'error';
  /** Route lines braid drew (0 before the first answer). */
  routesDrawn: number;
  /** Why the routes are drawn without braid (too big, refused), or null. */
  braidProblem: string | null;
  /** The street background failed (offline, blocked, bad token): its fallback color shows. */
  basemapError: string | null;
  /** Automatic labels left out because they had no room (drag or hide some stops). */
  labelsHidden: number;
  /**
   * The labels are drawn smaller than people can read at this preview size (under 4.5 CSS px):
   * the editor shows them faintly, thumbnails not at all. They print at full size. The editor
   * can say so: "Labels are too small to read at this preview size; they print at full size."
   */
  labelsTooSmall: boolean;
}

/** The interaction callbacks. The map never changes the document: it reports, the editor edits. */
export interface PosterCallbacks {
  /** The user panned, zoomed or rotated the map; sent when the gesture ends. */
  onViewChange?: ((view: MapView) => void) | undefined;
  onSelect?: ((selection: PosterSelection | null) => void) | undefined;
  /** A stop was dragged to `position` (where the pointer left it; the dot snaps to its lane). */
  onStopMove?: ((stopId: string, position: LonLat) => void) | undefined;
  /**
   * A label was dragged: its new offset from the dot in poster units, and the anchor it was
   * drawn with (an automatic label may have used another anchor than the document's: store both
   * so it does not jump). An offset of exactly [0, 0] means "place automatically" and is never
   * sent.
   */
  onLabelMove?:
    | ((stopId: string, offset: [number, number], anchor: StopLabel['anchor']) => void)
    | undefined;
  /** A sticker was moved, resized or rotated (sent when the gesture ends, or per key press). */
  onStickerChange?: ((sticker: Sticker) => void) | undefined;
  /**
   * Where the labels were drawn, each time they are placed again: for every drawn label, the
   * offset (poster units) and anchor a hand-placed label there would store. The editor uses it
   * to turn an automatic label into a hand-placed one without a jump (nudges, "place by hand").
   */
  onLabelsPlaced?: ((labels: ReadonlyMap<string, LabelPlacement>) => void) | undefined;
  /**
   * The lanes braid drew, after each answer for the current routes and view: hand the latest to
   * the export (ExportOptions.lanes) so the print has exactly these lanes (src/map/lanes.ts).
   */
  onLanes?: ((lanes: LaneSnapshot) => void) | undefined;
}

/** Where a label is drawn, as a hand-placed label would store it (see onLabelsPlaced). */
export interface LabelPlacement {
  offset: [number, number];
  anchor: StopLabel['anchor'];
  /** True when the map placed it (the document's offset is [0, 0]). */
  auto: boolean;
}
