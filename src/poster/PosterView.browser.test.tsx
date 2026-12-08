// Runs in real Chromium (Vitest browser mode, SwiftShader WebGL): PosterView draws the frame and
// the map, braid answers, and the callbacks fire. Plain background only: no network.
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import '@/fonts/load-fonts';
import { PosterView, type MapStatus } from './PosterView';
import { tinyPoster } from './test-poster';

const lastStatus = (list: MapStatus[]): MapStatus | undefined => list.at(-1);

describe('PosterView', () => {
  it('draws the frame and the routes side by side on the plain background', async () => {
    const statuses: MapStatus[] = [];
    const screen = await render(
      <div style={{ width: '420px' }}>
        <PosterView poster={tinyPoster()} onMapStatus={(s) => statuses.push(s)} />
      </div>,
    );
    await expect.poll(() => lastStatus(statuses)?.state, { timeout: 30_000 }).toBe('ready');
    expect(lastStatus(statuses)?.routesDrawn).toBe(2);
    expect(lastStatus(statuses)?.braidProblem).toBeNull();

    const figure = screen.getByTestId('poster-view');
    await expect.element(figure).toHaveAttribute('data-fonts-ready', 'true');
    await expect.element(screen.getByText('TINY LINES')).toBeVisible();
    await expect.element(screen.getByText('transitlife.co')).toBeVisible();
    // The legend lists both routes.
    await expect.element(screen.getByRole('list', { name: 'Lines on this poster' })).toBeVisible();
    // A3 portrait: the figure has the paper's aspect.
    const box = figure.element().getBoundingClientRect();
    expect(box.height / box.width).toBeCloseTo(420 / 297, 2);
    expect(figure.element().querySelector('canvas')).not.toBeNull();
  });

  it('draws plain lines when braid would refuse the routes', async () => {
    const poster = tinyPoster();
    const far = {
      ...poster.routes[1]!,
      id: 'r-far',
      geometry: {
        type: 'MultiLineString' as const,
        coordinates: [
          [
            [16.5, 52.5],
            [16.6, 52.5],
          ] as [number, number][],
        ],
      },
    };
    const statuses: MapStatus[] = [];
    await render(
      <div style={{ width: '300px' }}>
        <PosterView
          poster={{ ...poster, routes: [...poster.routes, far] }}
          onMapStatus={(s) => statuses.push(s)}
        />
      </div>,
    );
    await expect.poll(() => lastStatus(statuses)?.state, { timeout: 30_000 }).toBe('ready');
    expect(lastStatus(statuses)?.braidProblem).toMatch(/200 km/);
  });

  it('renders every layout without errors', async () => {
    for (const layout of ['classic', 'full-bleed', 'swiss', 'framed'] as const) {
      // One at a time: each render replaces the last.
      // oxlint-disable-next-line eslint/no-await-in-loop -- see above
      const screen = await render(
        <div style={{ width: '260px' }}>
          <PosterView poster={tinyPoster()} layoutOverride={layout} />
        </div>,
      );
      // oxlint-disable-next-line eslint/no-await-in-loop -- see above
      await expect
        .element(screen.getByTestId('poster-view'))
        .toHaveAttribute('data-layout', layout);
      // oxlint-disable-next-line eslint/no-await-in-loop -- see above
      await screen.unmount();
    }
  });
});
