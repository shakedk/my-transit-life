import { afterEach, describe, expect, it } from 'vitest';
import { areaKey } from './data/area-data';
import { useUiStore } from './ui-store';

afterEach(() => useUiStore.setState({ emptySystems: null }));

describe('known-empty systems', () => {
  it('collect per area, and start over for another area', () => {
    const tlv = areaKey([34.741, 32.031, 34.819, 32.119]);
    expect(tlv).toBe('34.74,32.03,34.82,32.12');
    const { noteEmptySystems } = useUiStore.getState();
    noteEmptySystems(tlv, ['o-b', 'o-a']);
    noteEmptySystems(tlv, ['o-a', 'o-c']);
    expect(useUiStore.getState().emptySystems).toEqual({ area: tlv, ids: ['o-a', 'o-b', 'o-c'] });
    noteEmptySystems('13.35,52.49,13.45,52.54', ['o-x']);
    expect(useUiStore.getState().emptySystems).toEqual({
      area: '13.35,52.49,13.45,52.54',
      ids: ['o-x'],
    });
  });

  it('do not change the store when nothing new is learned', () => {
    const { noteEmptySystems } = useUiStore.getState();
    noteEmptySystems('1.00,2.00,3.00,4.00', ['o-a']);
    const before = useUiStore.getState().emptySystems;
    noteEmptySystems('1.00,2.00,3.00,4.00', ['o-a']);
    expect(useUiStore.getState().emptySystems).toBe(before);
  });
});
