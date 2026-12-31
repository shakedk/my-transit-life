// Runs in real Chromium: a Hebrew route name and city take their own direction. The name wraps
// in full; the city is cut with an ellipsis at the end of its reading direction (the left),
// beside the English mode.
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-react';
import type { RouteSummary } from '@/domain/network';

if (!('process' in globalThis)) Object.assign(globalThis, { process: { env: {} } });
const { RouteText } = await import('./RouteText');

const base: RouteSummary = {
  id: '1001',
  onestopId: null,
  networkId: 'o-sv8-dan',
  shortName: '66',
  longName: 'ת. רכבת בני ברק-בני ברק<->מסוף רידינג-תל אביב יפו-11',
  mode: 'bus',
  color: null,
  textColor: null,
};

const israeli = {
  ...base,
  city: 'פתח תקוה → בני ברק → רמת גן → תל אביב יפו → בת ים',
  endpoints: 'ת. רכבת בני ברק ↔ מסוף רידינג ↔ תחנה מרכזית חדשה',
};

const style = (el: Element) => getComputedStyle(el);

describe('RouteText', () => {
  it('shows the endpoints and "Bus · city", each piece in its own direction', async () => {
    const screen = await render(
      <div style={{ width: '180px', display: 'flex' }}>
        <RouteText route={israeli} />
      </div>,
    );
    const title = screen.getByText(israeli.endpoints).element();
    expect(title.getAttribute('dir')).toBe('auto');
    expect(style(title).direction).toBe('rtl');
    // Too long for 180 px: wrapped in full, not cut.
    expect(title.scrollWidth).toBeLessThanOrEqual(title.clientWidth);
    // Two lines or more: taller than about two lines of its font size.
    expect(title.getBoundingClientRect().height).toBeGreaterThan(
      Number.parseFloat(style(title).fontSize) * 1.8,
    );

    const city = screen.getByTestId('route-city').element();
    expect(city.textContent).toBe(israeli.city);
    expect(style(city).direction).toBe('rtl');
    expect(style(city).textOverflow).toBe('ellipsis');
    expect(city.scrollWidth).toBeGreaterThan(city.clientWidth);
    // The mode stays whole, in English, before it.
    const line = city.parentElement;
    expect(line?.textContent).toBe(`Bus·${israeli.city}`);
    const mode = line?.firstElementChild;
    if (!mode) throw new Error('no mode');
    expect(style(mode).direction).toBe('ltr');
    expect(mode.getBoundingClientRect().right).toBeLessThanOrEqual(
      city.getBoundingClientRect().left,
    );
  });

  it('shows a route without them as before', async () => {
    const screen = await render(<RouteText route={{ ...base, longName: 'West – East' }} />);
    const title = screen.getByText('West – East').element();
    expect(style(title).direction).toBe('ltr');
    await expect.element(screen.getByText('Bus')).toBeVisible();
    await expect.element(screen.getByTestId('route-city')).not.toBeInTheDocument();
  });
});
