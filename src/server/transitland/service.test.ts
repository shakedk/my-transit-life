import { describe, expect, it, vi } from 'vitest';
import type { Bbox } from '@/domain/area';
import { NetworkError } from '@/domain/network';
import { UpstreamBudget } from '../upstream-budget';
import { createTransitlandClient } from './client';
import { LICENSE_CHECK_NOTE, TRANSITLAND_CREDIT } from './normalize';
import { operatorsEnvelope, rawOperatorSchema, routesEnvelope } from './schemas';
import {
  createTransitlandService,
  MAX_AREA_PAGES,
  MAX_LICENSE_FEEDS,
  SERVER_TTL_MS,
} from './service';
import { fixture, networkFailure, urlOf } from './test-fixtures';

const BVG = 'o-u33d-berlinerverkehrsbetriebe';
const DELFI = 'f-delfi~de';
const VBB = 'f-u3-günterangergüterverkehrsgmbh~coomnibusvermietungkg~fritzbeh';

/**
 * A service over a fake Transitland. `answer` returns a Response, a JSON body, or undefined
 * for a 404.
 */
function setup(
  answer: (url: URL) => unknown,
  options: {
    maxPages?: number;
    budget?: UpstreamBudget;
    now?: () => number;
    allowBods?: boolean;
  } = {},
) {
  const logs: string[] = [];
  const fetchMock = vi.fn<typeof fetch>((input) => {
    const result = answer(urlOf(input));
    if (result instanceof Response) return Promise.resolve(result);
    if (result === undefined) {
      return Promise.resolve(new Response('{"error":"not found"}', { status: 404 }));
    }
    return Promise.resolve(Response.json(result));
  });
  const log = (m: string) => {
    logs.push(m);
  };
  const client = createTransitlandClient({ apiKey: 'k', fetch: fetchMock, log });
  const service = createTransitlandService({ client, log, ...options });
  return { service, fetchMock, logs };
}

const path = (url: URL) => url.pathname.replace('/api/v2/rest/', '');
const calledUrl = (mock: ReturnType<typeof setup>['fetchMock'], call: number) =>
  urlOf(mock.mock.calls[call]![0]);

function bvgAnswers(url: URL): unknown {
  const id = url.searchParams.get('onestop_id');
  if (path(url) === 'operators') return fixture('operatorsBvg');
  if (path(url) === 'feeds' && id === DELFI) return fixture('feedDelfi');
  if (path(url) === 'feeds' && id === VBB) return fixture('feedVbb');
  return undefined;
}

describe('searchNetworks', () => {
  it('asks once per search (case and spaces ignored) and caches the answer', async () => {
    const { service, fetchMock } = setup(() => fixture('operatorsBvg'));
    const first = await service.searchNetworks('BVG ');
    const second = await service.searchNetworks('bvg');
    expect(first.map((n) => n.id)).toEqual([BVG]);
    expect(second).toEqual(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calledUrl(fetchMock, 0).searchParams.get('search')).toBe('bvg');
  });

  it('shares one upstream call between identical questions at the same time', async () => {
    const { service, fetchMock } = setup(() => fixture('operatorsBvg'));
    await Promise.all([service.searchNetworks('bvg'), service.searchNetworks('bvg')]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does not cache failures other than "not found"', async () => {
    let calls = 0;
    const { service, fetchMock } = setup(() =>
      ++calls === 1 ? { operators: 'junk' } : fixture('operatorsBvg'),
    );
    expect((await networkFailure(service.searchNetworks('bvg'))).code).toBe('upstream');
    expect(await service.searchNetworks('bvg')).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('getNetwork', () => {
  it("credits the network's GTFS feeds from their licenses", async () => {
    const { service, fetchMock } = setup(bvgAnswers);
    const { network, attributionComplete } = await service.getNetwork(BVG);
    expect(network.id).toBe(BVG);
    expect(network.attribution).toContain('Data source: DELFI e.V.');
    expect(network.attribution).toContain('unternehmen.vbb.de, CC-BY-4.0');
    expect(network.attribution?.endsWith(TRANSITLAND_CREDIT)).toBe(true);
    expect(attributionComplete).toBe(true);
    // DELFI says yes to both; VBB's flags are partly empty, but it is CC-BY-4.0.
    expect(network.saleUse).toBe('allowed');
    // The operator, then two feeds (the realtime feed is skipped).
    expect(fetchMock).toHaveBeenCalledTimes(3);
    await service.getNetwork(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it('still answers when a license cannot be read, but says to check it, and asks again soon', async () => {
    let t = 0;
    let broken = true;
    const { service, fetchMock } = setup(
      (url) =>
        path(url) === 'operators' || !broken ? bvgAnswers(url) : new Response('x', { status: 500 }),
      { now: () => t },
    );
    const degraded = await service.getNetwork(BVG);
    expect(degraded.attributionComplete).toBe(false);
    expect(degraded.network.attribution).toContain(LICENSE_CHECK_NOTE);
    expect(degraded.network.attribution).toContain(
      'https://www.transit.land/operators/o-u33d-berlinerverkehrsbetriebe',
    );
    expect(degraded.network.attribution?.length).toBeLessThanOrEqual(500);
    broken = false;
    t += SERVER_TTL_MS.networkIncomplete - 1;
    expect((await service.getNetwork(BVG)).attributionComplete).toBe(false);
    t += 1;
    const fixed = await service.getNetwork(BVG);
    expect(fixed.attributionComplete).toBe(true);
    expect(fixed.network.attribution).toContain('DELFI');
    expect(fetchMock.mock.calls.length).toBeGreaterThan(3);
  });

  it('treats a budget refusal while reading licenses as an incomplete credit', async () => {
    const { service } = setup(bvgAnswers, { budget: budget(2) });
    const detail = await service.getNetwork(BVG, { client: 'a' });
    expect(detail.attributionComplete).toBe(false);
    expect(detail.network.attribution).toContain(LICENSE_CHECK_NOTE);
  });

  it('says to check the license when the operator has more feeds than we read', async () => {
    const bvg = rawOperatorSchema.parse(
      operatorsEnvelope.parse(fixture('operatorsBvg')).operators[0],
    );
    const feeds = Array.from({ length: MAX_LICENSE_FEEDS + 1 }, (_, i) => ({
      onestop_id: `f-extra~${i}`,
      spec: 'GTFS',
    }));
    const operators = { operators: [{ ...bvg, feeds }] };
    const { service, logs } = setup((url) =>
      path(url) === 'operators'
        ? operators
        : {
            feeds: [
              {
                onestop_id: url.searchParams.get('onestop_id'),
                name: 'Extra',
                license: { spdx_identifier: 'CC-BY-4.0', url: 'https://example.org/l' },
              },
            ],
          },
    );
    const detail = await service.getNetwork(BVG);
    expect(detail.attributionComplete).toBe(false);
    expect(logs).toContain(
      `network: read ${MAX_LICENSE_FEEDS} of ${MAX_LICENSE_FEEDS + 1} feed licenses`,
    );
  });

  it('answers not-found for an unknown network, and remembers it', async () => {
    const { service, fetchMock } = setup(() => ({ operators: [] }));
    expect((await networkFailure(service.getNetwork('o-u33d-nope'))).code).toBe('not-found');
    expect((await networkFailure(service.getNetwork('o-u33d-nope'))).code).toBe('not-found');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('listRoutes', () => {
  it('pages through meta.after and merges the pages', async () => {
    const { service, fetchMock } = setup((url) =>
      url.searchParams.has('after') ? fixture('routesLastPage') : fixture('routesPage1'),
    );
    const routes = await service.listRoutes(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    const second = calledUrl(fetchMock, 1);
    expect(second.searchParams.get('after')).toBe('174089380');
    expect(second.searchParams.get('operator_onestop_id')).toBe(BVG);
    expect(second.searchParams.get('limit')).toBe('1000');
    expect(second.searchParams.has('bbox')).toBe(false);
    expect(routes.length).toBeGreaterThan(100);
    expect(routes.every((r) => r.networkId === BVG)).toBe(true);
    await service.listRoutes(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('stops when the cursor does not move, and at the page limit', async () => {
    const repeating = setup(() => fixture('routesPage1'), { maxPages: 3 });
    await repeating.service.listRoutes(BVG);
    expect(repeating.fetchMock).toHaveBeenCalledTimes(2); // page 2 repeats the cursor

    let after = 0;
    const endless = setup(
      () => ({ ...routesEnvelope.parse(fixture('routesPage1')), meta: { after: ++after } }),
      { maxPages: 3 },
    );
    await endless.service.listRoutes(BVG);
    expect(endless.fetchMock).toHaveBeenCalledTimes(3);
    expect(endless.logs).toContain('routes: stopped after 3 pages');
  });

  it('asks for the routes in an area only, and keeps each area apart in the cache', async () => {
    const { service, fetchMock } = setup(() => fixture('routesLastPage'));
    const telAviv: Bbox = [34.74, 32.03, 34.82, 32.12];
    const area = await service.listRoutes(BVG, undefined, telAviv);
    const first = calledUrl(fetchMock, 0);
    expect(first.searchParams.get('bbox')).toBe('34.74,32.03,34.82,32.12');
    expect(first.searchParams.get('operator_onestop_id')).toBe(BVG);
    expect(area.length).toBeGreaterThan(0);
    // The same area again: cached. Another area, or none: a new question.
    await service.listRoutes(BVG, undefined, telAviv);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await service.listRoutes(BVG, undefined, [34.7, 32, 34.9, 32.2]);
    await service.listRoutes(BVG);
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(calledUrl(fetchMock, 2).searchParams.has('bbox')).toBe(false);
  });

  it('lists every route when the area query times out, and does not keep that as the area', async () => {
    let slow = true;
    const { service, logs } = setup((url) => {
      if (url.searchParams.has('bbox') && slow) return new Response('', { status: 504 });
      return fixture('routesLastPage');
    });
    const area: Bbox = [13.33, 52.48, 13.47, 52.55];
    const first = await service.listAreaRoutes(BVG, undefined, area);
    expect(first.areaIgnored).toBe(true);
    expect(first.routes.length).toBeGreaterThan(0);
    expect(logs.some((m) => m.includes('timed out; listing all its routes'))).toBe(true);
    // Once Transitland has the area, the area list comes back.
    slow = false;
    expect((await service.listAreaRoutes(BVG, undefined, area)).areaIgnored).toBe(false);
  });

  it('passes other area errors on', async () => {
    const { service } = setup((url) =>
      url.searchParams.has('bbox') ? new Response('', { status: 500 }) : fixture('routesLastPage'),
    );
    await expect(
      service.listAreaRoutes(BVG, undefined, [13.33, 52.48, 13.47, 52.55]),
    ).rejects.toThrow(NetworkError);
  });

  it('returns an empty list for a network without routes', async () => {
    const { service } = setup(() => ({ routes: [] }));
    expect(await service.listRoutes(BVG)).toEqual([]);
  });
});

describe('getRouteGeometry and listStops', () => {
  it('make one upstream call together for the shape and the stops', async () => {
    const { service, fetchMock } = setup(() => fixture('bus100Detail'));
    const [geometry, stops] = await Promise.all([
      service.getRouteGeometry('174089541'),
      service.listStops('174089541'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(calledUrl(fetchMock, 0).href).toContain('/routes/174089541?include_geometry=true');
    expect(geometry.routeId).toBe('174089541');
    expect(stops).toHaveLength(38);
  });

  it('answers not-found when Transitland has no such route', async () => {
    const empty = setup(() => ({ routes: [] }));
    expect((await networkFailure(empty.service.getRouteGeometry('1'))).code).toBe('not-found');
    const missing = setup(() => undefined);
    expect((await networkFailure(missing.service.listStops('2'))).code).toBe('not-found');
  });
});

/** A budget whose clients get `capacity` calls and next to no refill. */
function budget(capacity: number) {
  return new UpstreamBudget({
    client: { capacity, refillPerSecond: 0.001 },
    global: { capacity: 100, refillPerSecond: 1 },
    daily: 100,
    clientDaily: 100,
  });
}

describe('the upstream budget', () => {
  it('refuses calls beyond the budget without calling out', async () => {
    const { service, fetchMock } = setup(() => fixture('operatorsBvg'), { budget: budget(1) });
    await service.searchNetworks('bvg', { client: 'a' });
    expect((await networkFailure(service.searchNetworks('vbb', { client: 'a' }))).code).toBe(
      'rate-limited',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Another client has its own share.
    await service.searchNetworks('vbb', { client: 'b' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('charges every page of a route list, and resumes a cut-short list where it stopped', async () => {
    const { service, fetchMock } = setup(
      (url) => (url.searchParams.has('after') ? fixture('routesLastPage') : fixture('routesPage1')),
      { budget: budget(1) },
    );
    // One token: page 1 is read (and kept), page 2 is refused.
    expect((await networkFailure(service.listRoutes(BVG, { client: 'a' }))).code).toBe(
      'rate-limited',
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Another client finishes it: only page 2 is new.
    const routes = await service.listRoutes(BVG, { client: 'b' });
    expect(routes.length).toBeGreaterThan(100);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(calledUrl(fetchMock, 1).searchParams.has('after')).toBe(true);
  });
});

const berlinArea = () => operatorsEnvelope.parse(fixture('operatorsBerlinArea'));

describe('listAreaSystems', () => {
  const MITTE: Bbox = [13.35, 52.49, 13.45, 52.54];
  const FLIXBUS_BODS = 'o-gc-flixbus';

  it('asks for the operators in the box once, and caches the answer for a day', async () => {
    let time = 0;
    const { service, fetchMock } = setup(() => fixture('operatorsBerlinArea'), {
      now: () => time,
    });
    const first = await service.listAreaSystems(MITTE);
    expect(first[0]?.shortName).toBe('BVG');
    expect(path(calledUrl(fetchMock, 0))).toBe('operators');
    expect(Object.fromEntries(calledUrl(fetchMock, 0).searchParams)).toEqual({
      bbox: '13.35,52.49,13.45,52.54',
      limit: '100',
    });
    time += SERVER_TTL_MS.area - 1;
    expect(await service.listAreaSystems([13.35, 52.49, 13.45, 52.54])).toBe(first);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    time += 2;
    await service.listAreaSystems(MITTE);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('hides BODS-only operators, like searchNetworks, unless allowBods', async () => {
    const hidden = setup(() => fixture('operatorsBerlinArea'));
    const ids = (await hidden.service.listAreaSystems(MITTE)).map((s) => s.id);
    expect(ids).toHaveLength(9);
    expect(ids).not.toContain(FLIXBUS_BODS);
    // FlixBus-de comes from DELFI, not BODS: it stays.
    expect(ids).toContain('o-u-flixbus~de');

    const shown = setup(() => fixture('operatorsBerlinArea'), { allowBods: true });
    expect((await shown.service.listAreaSystems(MITTE)).map((s) => s.id)).toContain(FLIXBUS_BODS);
  });

  it(`pages through meta.after, at most ${MAX_AREA_PAGES} pages`, async () => {
    const { operators } = berlinArea();
    const { service, fetchMock, logs } = setup((url) => {
      const after = Number(url.searchParams.get('after') ?? 0);
      return { operators: [operators[after]], meta: { after: after + 1 } };
    });
    const systems = await service.listAreaSystems(MITTE);
    expect(fetchMock).toHaveBeenCalledTimes(MAX_AREA_PAGES);
    expect(systems.map((s) => s.shortName ?? s.name)).toEqual([
      'BVG',
      'S-Bahn Berlin',
      'DB Regio Bus Ost GmbH1',
    ]);
    expect(calledUrl(fetchMock, 2).searchParams.get('after')).toBe('2');
    expect(logs).toEqual([`area: stopped after ${MAX_AREA_PAGES} pages`]);
  });

  it('stops at an empty page', async () => {
    const { service, fetchMock } = setup((url) =>
      url.searchParams.has('after')
        ? { operators: [], meta: { after: 9 } }
        : { ...berlinArea(), meta: { after: 5 } },
    );
    expect(await service.listAreaSystems(MITTE)).toHaveLength(9);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('charges every page to the budget, and keeps no list cut short by it', async () => {
    const { service, fetchMock } = setup(
      (url) =>
        url.searchParams.has('after')
          ? fixture('operatorsBerlinArea')
          : { operators: [], meta: null },
      { budget: budget(1) },
    );
    const { service: paged, fetchMock: pagedFetch } = setup(
      (url) =>
        url.searchParams.has('after')
          ? fixture('operatorsBerlinArea')
          : { ...berlinArea(), meta: { after: 1 } },
      { budget: budget(1) },
    );
    // An empty first page: done after one call.
    expect(await service.listAreaSystems(MITTE, { client: 'a' })).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    // Two pages and one token: page 2 is refused, and nothing is kept.
    expect((await networkFailure(paged.listAreaSystems(MITTE, { client: 'a' }))).code).toBe(
      'rate-limited',
    );
    expect(pagedFetch).toHaveBeenCalledTimes(1);
    // A caller with no per-client limit reads both pages again.
    expect(await paged.listAreaSystems(MITTE, { client: null })).toHaveLength(9);
    expect(pagedFetch).toHaveBeenCalledTimes(3);
  });

  it('answers "upstream" for an answer it cannot read, and asks again next time', async () => {
    let calls = 0;
    const { service, fetchMock } = setup(() =>
      ++calls === 1 ? { operators: 'junk' } : fixture('operatorsBerlinArea'),
    );
    expect((await networkFailure(service.listAreaSystems(MITTE))).code).toBe('upstream');
    expect(await service.listAreaSystems(MITTE)).toHaveLength(9);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
