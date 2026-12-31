import { describe, expect, it } from 'vitest';
import type { AreaSystem } from '@/domain/area';
import type { RouteSummary } from '@/domain/network';
import {
  compareLineNames,
  filterLines,
  foldedNames,
  groupByMode,
  linesOfMode,
  longDistanceSystems,
  shownSystems,
  sortLines,
  systemName,
} from './lines';

const system = (
  id: string,
  modes: AreaSystem['modes'],
  scope: AreaSystem['scope'] = 'local',
  shortName: string | null = null,
): AreaSystem => ({
  source: 'transitland',
  id: `o-u33d-${id}`,
  name: id,
  shortName,
  modes,
  scope,
  place: null,
});

const bvg = system('bvg', ['subway', 'tram', 'bus'], 'local', 'BVG');
const sbahn = system('sbahnberlin', ['rail'], 'local', 'S-Bahn Berlin');
const regio = system('dbregio', ['rail', 'bus'], 'regional', 'DB Regio');
const flix = system('flixbus', ['coach'], 'long-distance', 'Flixbus');
const obb = system('obb', ['rail'], 'long-distance', 'ÖBB');
const ice = system('dbfern', ['rail'], 'long-distance', 'DB Fernverkehr');
const train = system('flixtrain', ['rail'], 'long-distance', 'FlixTrain');

const route = (
  shortName: string,
  mode: RouteSummary['mode'] = 'subway',
  longName = '',
  networkId = bvg.id,
): RouteSummary => ({
  id: `${networkId}-${shortName}`,
  onestopId: null,
  networkId,
  shortName,
  longName,
  mode,
  color: null,
  textColor: null,
});

describe('systems by mode', () => {
  it('groups systems by mode in display order, each system once per mode', () => {
    const groups = groupByMode([bvg, sbahn, regio]);
    expect(groups.map((g) => g.mode)).toEqual(['subway', 'rail', 'tram', 'bus']);
    expect(groups.find((g) => g.mode === 'rail')?.systems.map(systemName)).toEqual([
      'S-Bahn Berlin',
      'DB Regio',
    ]);
    expect(groups.find((g) => g.mode === 'bus')?.systems.map(systemName)).toEqual([
      'BVG',
      'DB Regio',
    ]);
    expect(groupByMode([bvg, bvg])[0]?.systems).toHaveLength(1);
  });

  it('folds long-distance systems away until they are asked for', () => {
    const all = [bvg, sbahn, flix, obb, ice, train];
    expect(shownSystems(all, false).map(systemName)).toEqual(['BVG', 'S-Bahn Berlin']);
    expect(longDistanceSystems(all).map(systemName)).toEqual([
      'Flixbus',
      'ÖBB',
      'DB Fernverkehr',
      'FlixTrain',
    ]);
    // Opened, they join the modes they serve.
    const open = groupByMode(shownSystems(all, true));
    expect(open.map((g) => g.mode)).toEqual(['subway', 'rail', 'tram', 'bus', 'coach']);
    expect(open.find((g) => g.mode === 'rail')?.systems).toHaveLength(4);
  });

  it('hides systems known to have no lines in the area', () => {
    const all = [bvg, sbahn, flix];
    expect(shownSystems(all, false, new Set([sbahn.id])).map(systemName)).toEqual(['BVG']);
    expect(shownSystems(all, true, new Set([flix.id])).map(systemName)).toEqual([
      'BVG',
      'S-Bahn Berlin',
    ]);
  });

  it('names the first few folded systems, then how many more', () => {
    expect(foldedNames([flix, obb, ice, train])).toBe('Flixbus, ÖBB, DB Fernverkehr, +1');
    expect(foldedNames([flix, obb])).toBe('Flixbus, ÖBB');
    expect(foldedNames([])).toBe('');
  });

  it('uses the short name, else the full name', () => {
    expect(systemName(bvg)).toBe('BVG');
    expect(systemName({ name: 'Some Operator', shortName: ' ' })).toBe('Some Operator');
  });
});

describe('line names', () => {
  it('sorts naturally: U1, U2, … U10', () => {
    const names = ['U10', 'U2', 'U1', 'M10', 'M4', '100', '7', 'S41', 'S3'];
    expect(names.toSorted(compareLineNames)).toEqual([
      '7',
      '100',
      'M4',
      'M10',
      'S3',
      'S41',
      'U1',
      'U2',
      'U10',
    ]);
  });

  it('puts lines without a name last, and breaks ties by long name', () => {
    const sorted = sortLines([route('', 'bus', 'A'), route('U1', 'subway', 'B'), route('U1')]);
    expect(sorted.map((r) => `${r.shortName}|${r.longName}`)).toEqual(['U1|', 'U1|B', '|A']);
  });

  it("takes one mode's lines from several systems, each once", () => {
    const sbahnId = sbahn.id;
    const lines = linesOfMode(
      [
        [route('U2'), route('M10', 'tram'), route('U10'), route('U1')],
        [route('S41', 'rail', '', sbahnId), route('U2')],
      ],
      'subway',
    );
    expect(lines.map((r) => r.shortName)).toEqual(['U1', 'U2', 'U10']);
  });
});

describe('filterLines', () => {
  const lines = sortLines([
    route('U1', 'subway', 'Uhlandstr. – Warschauer Str.'),
    route('U2', 'subway', 'Pankow – Ruhleben'),
    route('U12', 'subway', 'Ruhleben – Warschauer Str.'),
    route('U3', 'subway', 'Krumme Lanke – Warschauer Str.'),
  ]);

  it('keeps every line for an empty query', () => {
    expect(filterLines(lines, '  ')).toHaveLength(4);
  });

  it('puts the exact number first, then numbers that start with it, then names', () => {
    expect(filterLines(lines, 'u1').map((r) => r.shortName)).toEqual(['U1', 'U12']);
    expect(filterLines(lines, 'U').map((r) => r.shortName)).toEqual(['U1', 'U2', 'U3', 'U12']);
    expect(filterLines(lines, 'ruhleben').map((r) => r.shortName)).toEqual(['U2', 'U12']);
    expect(filterLines(lines, 'warschauer').map((r) => r.shortName)).toEqual(['U1', 'U3', 'U12']);
  });

  it('finds nothing for an unknown line', () => {
    expect(filterLines(lines, 'X9')).toEqual([]);
  });
});
