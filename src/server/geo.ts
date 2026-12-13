// Geometry helpers for route shapes and stops. Pure functions, no I/O.
//
// Transitland sends each route as a MultiLineString with one line per shape variant (both
// directions, short turns, branches), and its stops in internal-id order. We clean the lines,
// put the longest one first (the one the poster draws: transit-braid takes one LineString per
// route) and sort the stops along it.

import {
  MAX_LINES_PER_GEOMETRY,
  MAX_POINTS_PER_LINE,
  type LonLat,
  type MultiLineString,
} from '@/domain/geo';

/** Mean Earth radius in metres (IUGG). */
const EARTH_RADIUS_M = 6_371_008.8;
const RAD = Math.PI / 180;

/** A position from untrusted input: the first two numbers of a GeoJSON position, else null. */
export function toLonLat(value: unknown): LonLat | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const lon: unknown = value[0];
  const lat: unknown = value[1];
  if (typeof lon !== 'number' || typeof lat !== 'number') return null;
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  if (lon < -180 || lon > 180 || lat < -90 || lat > 90) return null;
  return [lon, lat];
}

/** Great-circle distance in metres (haversine). */
export function distanceMeters(a: LonLat, b: LonLat): number {
  const dLat = (b[1] - a[1]) * RAD;
  const dLon = (b[0] - a[0]) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** A line's length in metres. */
export function lineLengthMeters(line: readonly LonLat[]): number {
  let total = 0;
  for (let i = 1; i < line.length; i++) total += distanceMeters(line[i - 1]!, line[i]!);
  return total;
}

/**
 * One untrusted line cleaned: valid positions only (3-D positions lose their height), no point
 * repeated twice in a row. Null when fewer than two points remain.
 */
export function cleanLine(value: unknown): LonLat[] | null {
  if (!Array.isArray(value)) return null;
  const line: LonLat[] = [];
  for (const raw of value) {
    const point = toLonLat(raw);
    if (!point) continue;
    const last = line.at(-1);
    if (last && last[0] === point[0] && last[1] === point[1]) continue;
    line.push(point);
  }
  return line.length >= 2 ? line : null;
}

/** At most `max` points (max >= 2), evenly spread, always keeping both ends. */
export function decimate(line: readonly LonLat[], max: number): LonLat[] {
  if (line.length <= max) return [...line];
  const out: LonLat[] = [];
  const step = (line.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(line[Math.round(i * step)]!);
  return out;
}

function samePoints(a: readonly LonLat[], b: readonly LonLat[], reversed: boolean): boolean {
  if (a.length !== b.length) return false;
  const n = a.length;
  for (let i = 0; i < n; i++) {
    const p = a[i]!;
    const q = b[reversed ? n - 1 - i : i]!;
    if (p[0] !== q[0] || p[1] !== q[1]) return false;
  }
  return true;
}

/**
 * The lines of an untrusted GeoJSON LineString or MultiLineString, ready for our contract:
 * cleaned (see cleanLine), without exact duplicates (forwards or backwards), longest first, at
 * most MAX_LINES_PER_GEOMETRY lines of at most MAX_POINTS_PER_LINE points. Empty when nothing
 * usable is left.
 */
export function sanitizeLines(geometry: unknown): LonLat[][] {
  if (typeof geometry !== 'object' || geometry === null) return [];
  const { type, coordinates } = geometry as { type?: unknown; coordinates?: unknown };
  let rawLines: unknown[];
  if (type === 'LineString') rawLines = [coordinates];
  else if (type === 'MultiLineString' && Array.isArray(coordinates)) rawLines = coordinates;
  else return [];

  const lines: { line: LonLat[]; length: number }[] = [];
  for (const raw of rawLines) {
    const line = cleanLine(raw);
    if (!line) continue;
    if (lines.some((l) => samePoints(l.line, line, false) || samePoints(l.line, line, true))) {
      continue;
    }
    lines.push({ line, length: lineLengthMeters(line) });
  }
  // Longest first; equal lengths keep the feed's order (the sort is stable).
  return lines
    .toSorted((a, b) => b.length - a.length)
    .slice(0, MAX_LINES_PER_GEOMETRY)
    .map(({ line }) => decimate(line, MAX_POINTS_PER_LINE));
}

/** A MultiLineString from sanitizeLines' output, or null when there are no lines. */
export function toMultiLineString(lines: LonLat[][]): MultiLineString | null {
  return lines.length > 0 ? { type: 'MultiLineString', coordinates: lines } : null;
}

/** Where a point falls along a line, in metres. */
export interface Projection {
  /** From the line's start to the point on the line nearest to it. */
  along: number;
  /** From the point to the line. */
  offset: number;
}

/**
 * A function that projects points onto `line`. It works in a flat local projection centred on
 * the line's mean latitude: accurate to well under 1 % across a city.
 */
export function lineProjector(line: readonly LonLat[]): (point: LonLat) => Projection {
  const meanLat = line.reduce((sum, p) => sum + p[1], 0) / Math.max(1, line.length);
  const kx = Math.cos(meanLat * RAD) * EARTH_RADIUS_M * RAD;
  const ky = EARTH_RADIUS_M * RAD;
  const xs = line.map((p) => p[0] * kx);
  const ys = line.map((p) => p[1] * ky);
  const start = [0];
  for (let i = 1; i < line.length; i++) {
    start.push(start[i - 1]! + Math.hypot(xs[i]! - xs[i - 1]!, ys[i]! - ys[i - 1]!));
  }

  return (point) => {
    const px = point[0] * kx;
    const py = point[1] * ky;
    if (line.length === 1) return { along: 0, offset: Math.hypot(px - xs[0]!, py - ys[0]!) };
    let best: Projection = { along: 0, offset: Number.POSITIVE_INFINITY };
    for (let i = 1; i < line.length; i++) {
      const x0 = xs[i - 1]!;
      const y0 = ys[i - 1]!;
      const dx = xs[i]! - x0;
      const dy = ys[i]! - y0;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.min(1, Math.max(0, ((px - x0) * dx + (py - y0) * dy) / len2)) : 0;
      const offset = Math.hypot(px - (x0 + t * dx), py - (y0 + t * dy));
      if (offset < best.offset) best = { along: start[i - 1]! + t * Math.sqrt(len2), offset };
    }
    return best;
  };
}

/**
 * `items` sorted by where they fall along `line`, from its start to its end. Items at the same
 * place keep their input order. An empty line keeps the input order.
 */
export function sortAlongLine<T>(
  items: readonly T[],
  line: readonly LonLat[],
  position: (item: T) => LonLat,
): T[] {
  if (line.length === 0) return [...items];
  const project = lineProjector(line);
  return items
    .map((item, index) => ({ item, index, along: project(position(item)).along }))
    .toSorted((a, b) => a.along - b.along || a.index - b.index)
    .map(({ item }) => item);
}
