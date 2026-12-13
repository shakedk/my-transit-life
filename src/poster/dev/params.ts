// The dev preview's query parameters (PosterPreview.tsx lists them). Untrusted input: only the
// listed values are accepted. Not a client module, so the page reads them on the server.

import { ORIENTATIONS, PAPER_SIZES, type Orientation, type PaperSize } from '@/domain/paper';
import { OPENFREEMAP_STYLES } from '@/domain/poster';
import { RENDER_LAYOUT_IDS, type RenderLayoutId } from '../layouts';
import { SAMPLE_IDS, type SampleId } from './samples';

export interface PreviewParams {
  layout: RenderLayoutId | null;
  sample: SampleId | null;
  basemap: string | null;
  paper: PaperSize | null;
  orientation: Orientation | null;
  shot: boolean;
  interactive: boolean;
  /** `all`: every stop's label on (the editor's default); else the showcase's curated set. */
  labels: 'all' | null;
  /** Adds the dev upload sticker (a "1902" roundel near the map's left edge). */
  sticker: boolean;
  /** Zoom in (or out) from the fitted view by this much, e.g. 1 for the dense center. */
  zoom: number;
}

const pick = <T extends string>(value: string | undefined, allowed: readonly T[]): T | null =>
  allowed.find((a) => a === value) ?? null;

/** A zoom change from -4 to 6, or 0 for anything else. */
function zoomDelta(value: string | undefined): number {
  if (value === undefined || !/^-?\d{1,2}(\.\d{1,2})?$/.test(value)) return 0;
  const n = Number(value);
  return n >= -4 && n <= 6 ? n : 0;
}

/** Reads the query parameters (untrusted: only listed values are accepted). */
export function parsePreviewParams(
  query: Readonly<Record<string, string | string[] | undefined>>,
): PreviewParams {
  const one = (key: string): string | undefined => {
    const v = query[key];
    return Array.isArray(v) ? v[0] : v;
  };
  return {
    layout: pick(one('layout'), RENDER_LAYOUT_IDS),
    sample: pick(one('sample'), SAMPLE_IDS),
    basemap: pick(one('basemap'), ['plain', ...OPENFREEMAP_STYLES, 'mapbox']),
    paper: pick(one('paper'), PAPER_SIZES),
    orientation: pick(one('orientation'), ORIENTATIONS),
    shot: one('shot') === '1',
    interactive: one('interactive') !== '0',
    labels: one('labels') === 'all' ? 'all' : null,
    sticker: one('sticker') === '1',
    zoom: zoomDelta(one('zoom')),
  };
}
