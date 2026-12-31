import { describe, expect, it } from 'vitest';
import { analyticsBatchSchema, MAX_BATCH } from './events';

const VISIT = '6f1c2a40-1b2c-4d5e-8f90-123456789abc';
const AT = '2027-01-01T10:00:00.000Z';
const view = { event: { name: 'page_view', props: { page: 'editor' } }, at: AT };

describe('the event catalog', () => {
  it('takes known events with their checked properties', () => {
    const batch = {
      visit: VISIT,
      events: [
        view,
        {
          event: { name: 'line_added', props: { mode: 'bus', system: 'o-sv8y-דן', lines: 3 } },
          at: AT,
        },
        {
          event: { name: 'order_step', props: { step: 'redeemed', mode: 'free', paper: 'A4' } },
          at: AT,
        },
      ],
    };
    expect(analyticsBatchSchema.safeParse(batch).success).toBe(true);
  });

  it('refuses unknown events, extra fields, long text and big batches', () => {
    const bad = (events: unknown[], visit = VISIT) =>
      analyticsBatchSchema.safeParse({ visit, events }).success;
    expect(bad([{ event: { name: 'keystroke', props: {} }, at: AT }])).toBe(false);
    expect(
      bad([{ event: { name: 'page_view', props: { page: '/order/secret-id' } }, at: AT }]),
    ).toBe(false);
    expect(
      bad([{ event: { name: 'look_applied', props: { look: 'x'.repeat(41) } }, at: AT }]),
    ).toBe(false);
    expect(bad([], VISIT)).toBe(false);
    expect(bad(Array.from({ length: MAX_BATCH + 1 }, () => view))).toBe(false);
    expect(bad([view], 'not-a-uuid')).toBe(false);
    expect(
      analyticsBatchSchema.safeParse({ visit: VISIT, events: [view], ip: '1.2.3.4' }).success,
    ).toBe(false);
  });
});
