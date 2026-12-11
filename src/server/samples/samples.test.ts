// Checks the bundled sample networks in public/samples/ (made by convert.ts) on every run: they
// must match the contract, credit their sources, and keep the normalisation's promises.

import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { multiLineStringSchema } from '@/domain/geo';
import { networkSummarySchema, routeSummarySchema, stopSummarySchema } from '@/domain/network';
import { lineLengthMeters, lineProjector } from '../geo';
import { compareRoutes } from '../transitland/normalize';
import { convertExtract, parseExtract, sampleIndex, samplePlans } from './convert';

const dir = new URL('../../../public/samples/', import.meta.url);
const read = (name: string): unknown => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));

const indexSchema = z.object({
  format: z.literal('transit-life-samples'),
  version: z.literal(1),
  networks: z.array(z.object({ network: networkSummarySchema, files: z.array(z.string()) })),
});
const fileSchema = z.object({
  format: z.literal('transit-life-sample'),
  version: z.literal(1),
  networkId: z.string(),
  title: z.string(),
  source: z.object({ license: z.object({ attribution_text: z.string() }) }),
  routes: z.array(
    z.object({
      route: routeSummarySchema,
      geometry: multiLineStringSchema,
      stops: z.array(stopSummarySchema),
    }),
  ),
});

const index = indexSchema.parse(read('index.json'));

describe('public/samples', () => {
  it('lists the BVG sample network, with an id that never clashes with the live one', () => {
    expect(index.networks.map(({ network }) => [network.id, network.source])).toEqual([
      ['o-u33d-berlinerverkehrsbetriebe~sample', 'sample'],
    ]);
  });

  it('ships only the files the index lists (and their credits)', () => {
    const listed = index.networks.flatMap((n) => n.files);
    const shipped = readdirSync(dir).filter(
      (name) => name.endsWith('.json') && name !== 'index.json',
    );
    expect(shipped.toSorted()).toEqual(listed.toSorted());
  });

  it('mentions every file in ATTRIBUTION.md', () => {
    const attribution = readFileSync(new URL('ATTRIBUTION.md', dir), 'utf8');
    for (const { files } of index.networks) {
      for (const file of files) expect(attribution).toContain(file);
    }
  });

  describe.each(index.networks)('$network.name', ({ network, files }) => {
    const samples = files.map((file) => fileSchema.parse(read(file)));
    const routes = samples.flatMap((sample) => sample.routes);

    it("credits each file's source in the network's attribution", () => {
      for (const sample of samples) {
        expect(network.attribution).toContain(sample.source.license.attribution_text);
      }
    });

    it('lists routes in display order across its files (mode, then name)', () => {
      const summaries = routes.map((r) => r.route);
      expect(summaries.map((r) => r.id)).toEqual(
        summaries.toSorted(compareRoutes).map((r) => r.id),
      );
    });

    it('has unique route ids, all in this network', () => {
      expect(routes.length).toBeGreaterThan(0);
      expect(new Set(routes.map((r) => r.route.id)).size).toBe(routes.length);
      expect(samples.every((s) => s.networkId === network.id)).toBe(true);
      expect(routes.every((r) => r.route.networkId === network.id)).toBe(true);
    });

    it('gives a stop id the same name and place in every route', () => {
      const seen = new Map<string, string>();
      for (const { stops } of routes) {
        for (const stop of stops) {
          const value = `${stop.name}@${stop.position.join(',')}`;
          expect(seen.get(stop.id) ?? value).toBe(value);
          seen.set(stop.id, value);
        }
      }
    });

    it('puts the longest line first and sorts stops along it', () => {
      for (const { geometry, stops } of routes) {
        const lengths = geometry.coordinates.map((line) => lineLengthMeters(line));
        expect(Math.max(...lengths)).toBe(lengths[0]);
        const project = lineProjector(geometry.coordinates[0]!);
        const along = stops.map((stop) => project(stop.position).along);
        expect(along).toEqual(along.toSorted((a, b) => a - b));
        expect(new Set(stops.map((s) => s.id)).size).toBe(stops.length);
      }
    });
  });
});

/** A small extract with one tram route, two lines and messy stops. */
function extract() {
  return parseExtract({
    id: 'x',
    title: 'X',
    source: { api: 'test' },
    license: {
      feed_onestop_id: 'f-x',
      feed_name: 'X',
      license_url: 'https://example.org',
      spdx: null,
      attribution_text: 'Credit X.',
    },
    operator: { onestop_id: 'o-u33d-x', name: 'X', short_name: null, city: 'C', country: 'D' },
    routes: [
      {
        onestop_id: 'r-u33d-1',
        route_short_name: ' 1 ',
        route_long_name: null,
        route_type: 900,
        route_color: 'ff0000',
        route_text_color: null,
        geometry: {
          type: 'MultiLineString',
          coordinates: [
            [
              [13, 52],
              [13, 52.01],
            ],
            [
              [13, 52],
              [13, 52.1],
            ],
          ],
        },
        stops: [
          { onestop_id: 's-u33d-b', name: 'B', station: null, coordinates: [13, 52.05] },
          { onestop_id: 's-u33d-a', name: 'A', station: 'A', coordinates: [13, 52.001] },
          { onestop_id: 's-u33d-a', name: 'A', station: 'A', coordinates: [13, 52.001] },
          { onestop_id: 's-u33d-z', name: 'Z', station: null, coordinates: [500, 1] },
        ],
      },
    ],
  });
}

describe('convertExtract', () => {
  it('refuses a malformed extract', () => {
    expect(() => parseExtract(null)).toThrow(z.ZodError);
    expect(() => parseExtract({ id: 'x' })).toThrow(z.ZodError);
  });

  it('normalises routes, lines and stops like the live proxy', () => {
    const sample = convertExtract(extract(), 'o-u33d-x~sample');
    const [first] = sample.routes;
    expect(first?.route).toEqual({
      id: 'r-u33d-1',
      onestopId: 'r-u33d-1',
      networkId: 'o-u33d-x~sample',
      shortName: '1',
      longName: '',
      mode: 'tram',
      color: '#FF0000',
      textColor: null,
    });
    expect(first?.geometry.coordinates[0]).toEqual([
      [13, 52],
      [13, 52.1],
    ]);
    expect(first?.stops.map((s) => s.id)).toEqual(['s-u33d-a', 's-u33d-b']);
    expect(sample.source).toMatchObject({
      api: 'test',
      license: { attribution_text: 'Credit X.' },
    });
  });

  it('refuses a route without a usable shape', () => {
    const bad = extract();
    bad.routes[0]!.geometry = { type: 'MultiLineString', coordinates: [] };
    expect(() => convertExtract(bad, 'o-u33d-x~sample')).toThrow(/no usable geometry/u);
  });

  it('builds the index from the plans', () => {
    const plans = samplePlans(new Map());
    const built = sampleIndex(plans);
    expect(built.networks.map((n) => n.network.source)).toEqual(['sample']);
    expect(built.networks.map((n) => n.network.id)).toEqual(
      index.networks.map((n) => n.network.id),
    );
  });
});
