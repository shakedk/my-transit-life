// One styled sample poster per layout, for the dev preview and screenshots: each shows what its
// layout is for (a whole network, a single line, a dark night map, a print with a legend).

import type { Orientation } from '@/domain/paper';
import type { Basemap, Poster } from '@/domain/poster';
import { routeLine } from '@/map/braid-input';
import { toLocal } from '@/map/geo-math';
import { fitPosterView } from '../fit';
import type { RenderLayoutId } from '../layouts';
import { samplePoster, withRoutes, type SampleId } from './samples';

export interface Showcase {
  layout: RenderLayoutId;
  sample: SampleId;
  poster: Poster;
}

type Style = Pick<Poster, 'palette' | 'fonts' | 'text' | 'style'> & { basemap: Basemap };

const STYLES: Readonly<
  Record<
    RenderLayoutId,
    { sample: SampleId; routes?: string[]; orientation?: Orientation; style: Style }
  >
> = {
  classic: {
    sample: 'berlin-ubahn',
    style: {
      basemap: { kind: 'plain', color: '#ece8df' },
      palette: {
        paper: '#f6f3ec',
        ink: '#1d1d1b',
        accent: '#1d1d1b',
        stopFill: '#ffffff',
        stopStroke: '#1d1d1b',
      },
      fonts: { title: 'bebas-neue', body: 'inter' },
      text: {
        title: 'Berlin U-Bahn',
        subtitle: 'Eight lines under the city, side by side where they share the track',
      },
      style: {
        lineWidth: 7,
        lineGap: 1.5,
        dot: { shape: 'circle', size: 10, fill: null, stroke: null },
        labelSize: 11,
      },
    },
  },
  'full-bleed': {
    sample: 'berlin-tram',
    orientation: 'landscape',
    style: {
      basemap: { kind: 'plain', color: '#1b2130' },
      palette: {
        paper: '#11151e',
        ink: '#f2efe8',
        accent: '#f4c542',
        stopFill: '#1b2130',
        stopStroke: '#f2efe8',
      },
      fonts: { title: 'oswald', body: 'inter' },
      text: {
        title: 'Metrotram Berlin',
        subtitle: 'The M-lines of the east, bundled street by street',
      },
      style: {
        lineWidth: 6,
        lineGap: 1.5,
        dot: { shape: 'circle', size: 8, fill: null, stroke: null },
        labelSize: 9.5,
      },
    },
  },
  swiss: {
    sample: 'berlin-ubahn',
    routes: ['r-u336-u2'],
    style: {
      basemap: { kind: 'plain', color: '#efefeb' },
      palette: {
        paper: '#ffffff',
        ink: '#111111',
        accent: '#111111',
        stopFill: '#ffffff',
        stopStroke: '#111111',
      },
      fonts: { title: 'archivo', body: 'inter' },
      text: {
        title: 'Pankow – Ruhleben',
        subtitle:
          'Across Berlin from the north-east to the west, under Alexanderplatz and Potsdamer Platz',
      },
      style: {
        lineWidth: 12,
        lineGap: 2,
        dot: { shape: 'bar', size: 18, fill: null, stroke: null },
        labelSize: 13,
      },
    },
  },
  framed: {
    sample: 'london-underground',
    style: {
      basemap: { kind: 'plain', color: '#efe9dc' },
      palette: {
        paper: '#f8f4eb',
        ink: '#262626',
        accent: '#a8322a',
        stopFill: '#ffffff',
        stopStroke: '#262626',
      },
      fonts: { title: 'ibm-plex-sans', body: 'ibm-plex-sans' },
      text: {
        title: 'London Underground',
        subtitle: 'Eight lines of the Tube, where they run together',
      },
      style: {
        lineWidth: 5,
        lineGap: 1,
        dot: { shape: 'circle', size: 7, fill: null, stroke: null },
        labelSize: 8.5,
      },
    },
  },
};

/** True when the stop is within 400 m of an end of one of its routes' lines. */
function isTerminus(poster: Poster, stop: Poster['stops'][number]): boolean {
  for (const route of poster.routes) {
    if (!stop.routeIds.includes(route.id)) continue;
    const line = routeLine(route);
    const ends = line ? [line[0], line.at(-1)] : [];
    for (const end of ends) {
      if (!end) continue;
      const d = toLocal(stop.position, end);
      if (Math.hypot(d[0], d[1]) < 400) return true;
    }
  }
  return false;
}

/**
 * A whole network labels only its interchanges and termini (as a designer would start); a single
 * line labels every stop.
 */
function curateLabels(poster: Poster): Poster {
  if (poster.routes.length < 2) return poster;
  return {
    ...poster,
    stops: poster.stops.map((stop) => ({
      ...stop,
      label: { ...stop.label, visible: stop.routeIds.length > 1 || isTerminus(poster, stop) },
    })),
  };
}

/** The showcase poster for a layout (fitted to its routes). */
export function showcase(
  layout: RenderLayoutId,
  overrides: { sample?: SampleId | undefined } = {},
): Showcase {
  const def = STYLES[layout];
  const sample = overrides.sample ?? def.sample;
  let poster = samplePoster(sample);
  if (def.routes && sample === def.sample) poster = withRoutes(poster, def.routes);
  poster = curateLabels(poster);
  // Another network keeps its own words and line style; the look (colors, fonts, background)
  // is the layout's.
  const own = sample === def.sample;
  poster = {
    ...poster,
    ...def.style,
    text: own ? def.style.text : poster.text,
    style: own ? def.style.style : poster.style,
    // The schema has no `swiss` yet: the document says classic, PosterView draws swiss.
    layout: {
      ...poster.layout,
      id: layout === 'swiss' ? 'classic' : layout,
      orientation: def.orientation ?? poster.layout.orientation,
    },
  };
  poster = { ...poster, view: fitPosterView(poster, { layoutId: layout }) };
  return { layout, sample, poster };
}
