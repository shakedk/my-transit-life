'use client';
// The Place and Lines steps' search area (src/editor/area.ts) in the UI store, and the systems in
// it. The area is per poster: another poster opened in the tab starts without one.

import { useMemo } from 'react';
import { useAreaSystems, type AsyncState } from '@/data/hooks';
import { formatBbox, roundBboxOutward, type AreaSystem, type Bbox } from '@/domain/area';
import { posterArea, type PlaceName, type SearchArea } from '../area';
import { useEditorStore } from '../store';
import { useUiStore } from '../ui-store';
import { useNetworkProvider } from './network-data';

/** The open poster's search area, or null. */
export function useSearchArea(): SearchArea | null {
  const posterId = useEditorStore((s) => s.poster.id);
  const area = useUiStore((s) => s.area);
  return area?.posterId === posterId ? area : null;
}

/** The open poster's search area, outside React. */
export function currentSearchArea(): SearchArea | null {
  const area = useUiStore.getState().area;
  return area?.posterId === useEditorStore.getState().poster.id ? area : null;
}

/**
 * Searches the area the poster's map shows now. `place` is the place just picked; left out,
 * the place picked before stays.
 */
export function searchThisArea(place?: PlaceName | null): void {
  const { poster } = useEditorStore.getState();
  const before = currentSearchArea();
  useUiStore.getState().setArea({
    posterId: poster.id,
    place: place === undefined ? (before?.place ?? null) : place,
    bbox: posterArea(poster),
    view: poster.view,
  });
}

/**
 * Gives the open poster a search area when it has none: the map as it is now, searched at once
 * when `search` (a poster with systems, or the Lines step), else only noted (a new poster waits
 * for a place, so it costs no call). A noted area is searched once `search` asks for it.
 */
export function startSearchArea(search: boolean): void {
  const before = currentSearchArea();
  if (before && (before.bbox || !search)) return;
  const { poster } = useEditorStore.getState();
  useUiStore.getState().setArea({
    posterId: poster.id,
    place: before?.place ?? null,
    bbox: search ? posterArea(poster) : null,
    view: poster.view,
  });
}

/** An area as the key of its known-empty systems (the grid the route lists use). */
export const areaKey = (bbox: Bbox): string => formatBbox(roundBboxOutward(bbox));

const NONE: ReadonlySet<string> = new Set();

/** The systems known to have no lines in the open poster's search area (see noteEmptySystems). */
export function useEmptySystems(): ReadonlySet<string> {
  const area = useSearchArea();
  const empty = useUiStore((s) => s.emptySystems);
  const key = area?.bbox ? areaKey(area.bbox) : null;
  return useMemo(() => (key && empty?.area === key ? new Set(empty.ids) : NONE), [key, empty]);
}

/** The systems in the open poster's search area (idle until something was searched). */
export function usePosterAreaSystems(retry = 0): AsyncState<AreaSystem[]> {
  const area = useSearchArea();
  const provider = useNetworkProvider();
  return useAreaSystems(area?.bbox ?? null, { provider, retry });
}
