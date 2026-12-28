import type { PatternSelection } from "./patterns";

/**
 * Design settings for one poster, from `public/designConfig`. The files have
 * many optional, free-form fields; a schema comes with the data model work.
 */
// biome-ignore lint/suspicious/noExplicitAny: free-form JSON until it gets a schema
export type RouteDesignConfig = Record<string, any>;

/** Route geometry and stops, from `public/data`. Free-form until round 6. */
// biome-ignore lint/suspicious/noExplicitAny: free-form JSON until round 6
export type RouteData = Record<string, any>;

/** Per-stop edits stored on the poster (label position, name, visibility). */
export type StopDataFromDB = Record<string, Record<string, unknown>>;

export interface PosterLayoutProps {
  routeData: RouteData;
  routeDesignConfig: RouteDesignConfig;
  isInEditMode: boolean;
  isPrintMode: boolean;
  stopDataFromDB: StopDataFromDB;
  posterID?: string;
  displsyedPatternsFromDB: PatternSelection;
}
