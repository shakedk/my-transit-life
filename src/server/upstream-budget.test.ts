import { describe, expect, it, vi } from 'vitest';
import {
  CLIENT_DAILY_SHARE,
  CLIENT_REQUEST_LIMIT,
  CLIENT_UPSTREAM_LIMIT,
  DEFAULT_DAILY_BUDGET,
  GLOBAL_UPSTREAM_LIMIT,
} from './context';
import { DEFAULT_MAX_PAGES } from './transitland/service';
import {
  BUDGET_MESSAGES,
  BudgetError,
  dailyBudgetFromEnv,
  UpstreamBudget,
  type UpstreamBudgetOptions,
} from './upstream-budget';

vi.mock('server-only', () => ({}));

const DAY = 86_400_000;

function setup(overrides: Partial<UpstreamBudgetOptions> = {}) {
  let t = 10 * DAY + 1000; // just after midnight UTC
  const budget = new UpstreamBudget({
    client: { capacity: 3, refillPerSecond: 0.1 },
    global: { capacity: 5, refillPerSecond: 1 },
    daily: 8,
    clientDaily: 4,
    now: () => t,
    ...overrides,
  });
  return {
    budget,
    advance: (ms: number) => {
      t += ms;
    },
  };
}

function refusal(fn: () => void): BudgetError {
  try {
    fn();
  } catch (error) {
    if (error instanceof BudgetError) return error;
    throw error;
  }
  throw new Error('expected a BudgetError');
}

describe('UpstreamBudget', () => {
  it("limits one client's burst well before the global one", () => {
    const { budget } = setup();
    for (let i = 0; i < 3; i++) budget.charge('a');
    const error = refusal(() => budget.charge('a'));
    expect(error.meter).toBe('client');
    expect(error.code).toBe('rate-limited');
    expect(error.message).toBe(BUDGET_MESSAGES.client);
    expect(error.retryAfterSeconds).toBe(10);
    // Others still get through.
    budget.charge('b');
    expect(budget.usedToday).toBe(4);
  });

  it('charges an unknown client (null) to the global meters only', () => {
    const { budget, advance } = setup();
    for (let i = 0; i < 5; i++) budget.charge(null);
    expect(refusal(() => budget.charge(null)).meter).toBe('global');
    advance(3000);
    for (let i = 0; i < 3; i++) budget.charge(null);
    expect(budget.usedToday).toBe(8);
    expect(refusal(() => budget.charge(null)).meter).toBe('daily');
    // Known clients' own meters are untouched.
    expect(refusal(() => budget.charge('a')).meter).toBe('daily');
  });

  it('refuses everyone when the global bucket is empty, and charges nothing when it refuses', () => {
    const { budget } = setup();
    budget.charge('a');
    budget.charge('b');
    budget.charge('c');
    budget.charge('d');
    budget.charge('e');
    const error = refusal(() => budget.charge('f'));
    expect(error.meter).toBe('global');
    expect(budget.usedToday).toBe(5);
  });

  it("caps one client's day at its share, even when it paces itself", () => {
    const { budget, advance } = setup();
    for (let i = 0; i < 4; i++) {
      budget.charge('slow');
      advance(60_000);
    }
    const error = refusal(() => budget.charge('slow'));
    expect(error.meter).toBe('client');
    expect(error.retryAfterSeconds).toBeGreaterThan(80_000);
  });

  it('stops at the daily budget with a 503 notice, until midnight UTC', () => {
    const { budget, advance } = setup();
    for (const client of ['a', 'a', 'b', 'b', 'c', 'c', 'd', 'd']) {
      budget.charge(client);
      advance(2_000);
    }
    const error = refusal(() => budget.charge('fresh'));
    expect(error.meter).toBe('daily');
    expect(error.code).toBe('unavailable');
    expect(error.message).toBe(BUDGET_MESSAGES.daily);
    expect(error.retryAfterSeconds).toBeGreaterThan(80_000);
    expect(error.retryAfterSeconds).toBeLessThanOrEqual(86_400);
    advance(DAY);
    budget.charge('fresh');
    expect(budget.usedToday).toBe(1);
  });

  it('without per-client limits (the dev server) lets one client use everyone’s, up to the day', () => {
    const { budget, advance } = setup({ client: null, clientDaily: null });
    for (let i = 0; i < 5; i++) budget.charge('a');
    expect(refusal(() => budget.charge('a')).meter).toBe('global');
    advance(3000);
    for (let i = 0; i < 3; i++) budget.charge('a');
    expect(budget.usedToday).toBe(8);
    const error = refusal(() => budget.charge('a'));
    expect(error.meter).toBe('daily');
    expect(error.code).toBe('unavailable');
  });

  it('turns live fetching off with a daily budget of 0', () => {
    const { budget } = setup({ daily: 0 });
    expect(refusal(() => budget.charge('a')).meter).toBe('daily');
  });
});

describe('the configured limits', () => {
  it('let a client open a big network in one burst', () => {
    // A 25-page route list (Dan) and a dozen routes (geometry and stops: two calls each).
    expect(CLIENT_UPSTREAM_LIMIT.capacity).toBeGreaterThanOrEqual(DEFAULT_MAX_PAGES + 12 * 2);
    // Then one call every 10 s, and 40 % of the day.
    expect(CLIENT_UPSTREAM_LIMIT.refillPerSecond).toBe(1 / 10);
    expect(CLIENT_DAILY_SHARE).toBe(0.4);
  });

  it('keep a client within everyone: burst, pace and day', () => {
    expect(CLIENT_UPSTREAM_LIMIT.capacity).toBeLessThanOrEqual(GLOBAL_UPSTREAM_LIMIT.capacity);
    expect(CLIENT_UPSTREAM_LIMIT.refillPerSecond * 10).toBeLessThanOrEqual(
      GLOBAL_UPSTREAM_LIMIT.refillPerSecond,
    );
    // No one client can spend the day: others keep at least 60 % of it.
    expect(CLIENT_DAILY_SHARE).toBeLessThan(0.5);
    // A client may still ask for as many cached answers as upstream calls.
    expect(CLIENT_REQUEST_LIMIT.capacity).toBeGreaterThanOrEqual(CLIENT_UPSTREAM_LIMIT.capacity);
  });

  it('defaults the daily budget to under the 10,000 calls a month the plan includes', () => {
    expect(DEFAULT_DAILY_BUDGET * 31).toBeLessThan(10_000);
  });
});

describe('dailyBudgetFromEnv', () => {
  it('reads TRANSITLAND_DAILY_BUDGET and ignores bad values', () => {
    expect(dailyBudgetFromEnv({}, 300)).toBe(300);
    expect(dailyBudgetFromEnv({ TRANSITLAND_DAILY_BUDGET: '1000' }, 300)).toBe(1000);
    expect(dailyBudgetFromEnv({ TRANSITLAND_DAILY_BUDGET: '0' }, 300)).toBe(0);
    for (const bad of ['', '-5', '1e9', 'lots', '12.5', '9999999999']) {
      expect(dailyBudgetFromEnv({ TRANSITLAND_DAILY_BUDGET: bad }, 300)).toBe(300);
    }
  });
});
