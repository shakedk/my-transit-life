// Agent B (map/render) owns this file. PLACEHOLDER: B may extend it; keep the exported names.
//
// The background choices the style panel (agent C) offers, and whether Mapbox is available.

import { OPENFREEMAP_STYLES, type Basemap } from '@/domain/poster';

export interface BasemapChoice {
  /** Shown in the style panel. */
  label: string;
  basemap: Basemap;
}

const FALLBACK = '#e9e5dc';

/** The Mapbox token baked in at build time (NEXT_PUBLIC_), or null. Public by design. */
export function mapboxToken(): string | null {
  const token = process.env['NEXT_PUBLIC_MAPBOX_TOKEN']?.trim();
  return token ? token : null;
}

/** Background choices: plain and OpenFreeMap always, Mapbox styles only with a token. */
export function basemapChoices(token: string | null): BasemapChoice[] {
  const choices: BasemapChoice[] = [
    { label: 'Plain color', basemap: { kind: 'plain', color: FALLBACK } },
    ...OPENFREEMAP_STYLES.map((style) => ({
      label: `Streets: ${style}`,
      basemap: { kind: 'openfreemap', style, fallbackColor: FALLBACK } satisfies Basemap,
    })),
  ];
  if (token) {
    for (const styleId of ['mapbox/light-v11', 'mapbox/dark-v11', 'mapbox/streets-v12']) {
      choices.push({
        label: `Mapbox: ${styleId.slice('mapbox/'.length)}`,
        basemap: { kind: 'mapbox', styleId, fallbackColor: FALLBACK },
      });
    }
  }
  return choices;
}
