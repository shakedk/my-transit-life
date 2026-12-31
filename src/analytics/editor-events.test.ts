import { describe, expect, it } from 'vitest';
import { applyLook } from '@/editor/actions';
import { LOOKS } from '@/editor/looks';
import { fixturePosterRoute, testPoster } from '@/editor/testing/fixtures';
import { posterEvents } from './editor-events';

describe('poster events', () => {
  const poster = { ...testPoster(), routes: [fixturePosterRoute(0), fixturePosterRoute(1)] };

  it('notes added and removed lines with their mode and system', () => {
    const [first, ...rest] = poster.routes;
    if (!first) throw new Error('the test poster has routes');
    const fewer = { ...poster, routes: rest };
    expect(posterEvents(fewer, poster)).toEqual([
      {
        name: 'line_added',
        props: { mode: first.mode, system: first.networkId, lines: poster.routes.length },
      },
    ]);
    expect(posterEvents(poster, fewer)).toEqual([
      { name: 'line_removed', props: { mode: first.mode } },
    ]);
  });

  it('notes a Look and a map style, once', () => {
    const look = LOOKS.find((l) => l.map !== 'plain') ?? LOOKS[0];
    if (!look) throw new Error('no looks');
    const styled = applyLook(poster, look);
    const events = posterEvents(poster, styled).map((e) => e.name);
    expect(events).toContain('look_applied');
    expect(posterEvents(styled, styled)).toEqual([]);
  });

  it('ignores opening another poster', () => {
    expect(posterEvents(testPoster('a'), { ...testPoster('b'), routes: [] })).toEqual([]);
  });
});
