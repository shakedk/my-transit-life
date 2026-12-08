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
}

const pick = <T extends string>(value: string | undefined, allowed: readonly T[]): T | null =>
  allowed.find((a) => a === value) ?? null;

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
  };
}
