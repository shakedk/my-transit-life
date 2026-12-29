// What calls to Transitland may cost. Every upstream call (not every request: one route list can
// be 25 pages) is charged to four meters, and it goes out only if all four have room:
//
//   1. the asking client's bucket          a burst, then a slow refill
//   2. the asking client's daily share     40 % of the daily budget by default
//   3. everyone's bucket                   Transitland's own rate limit (about 60 a minute)
//   4. everyone's daily budget             TRANSITLAND_DAILY_BUDGET, under the monthly cap
//
// The development server (`pnpm dev`) passes null for the first two: no per-client limits, while
// everyone's bucket and the daily budget still count (context.ts). A call with no known client
// (null: the server cannot tell clients apart) also skips the first two.
//
// When the daily budget is spent, cached answers still work (they cost nothing) and the sample
// networks still work; fresh questions answer 503 with a notice until midnight UTC.
//
// Place search (Geoapify) has a budget of its own, with its own numbers and messages
// (context.ts, geoapify/service.ts).
//
// In memory, per server process: several instances each count on their own (see
// docs/v2/notes/fix-security.md).

import { NetworkError } from '@/domain/network';
import { LruCache } from './lru-cache';
import { RateLimiter } from './rate-limit';

export interface BucketLimit {
  capacity: number;
  refillPerSecond: number;
}

export interface UpstreamBudgetOptions {
  /** Upstream calls one client may cause: bursts, then a slow refill. Null: no limit. */
  client: BucketLimit | null;
  /** Upstream calls from everyone together. */
  global: BucketLimit;
  /** Upstream calls per UTC day, from everyone together. 0 turns live fetching off. */
  daily: number;
  /** Upstream calls per UTC day one client may cause. Null: no limit. */
  clientDaily: number | null;
  /** What each refusal says (default BUDGET_MESSAGES, for live transit data). */
  messages?: Readonly<Record<BudgetError['meter'], string>>;
  now?: () => number;
}

/** Thrown when a meter is empty: a NetworkError with how long to wait. */
export class BudgetError extends NetworkError {
  readonly retryAfterSeconds: number;
  readonly meter: 'client' | 'global' | 'daily';
  constructor(
    meter: BudgetError['meter'],
    code: 'rate-limited' | 'unavailable',
    message: string,
    retryAfterSeconds: number,
  ) {
    super(code, message);
    this.name = 'BudgetError';
    this.meter = meter;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export const BUDGET_MESSAGES = {
  client:
    'You have loaded a lot of live data in a short time. Try again in a few minutes; the sample networks still work.',
  global: 'Live data is busy right now. Try again in a minute.',
  daily:
    "Live data has reached today's limit on this server. Networks already loaded today still work, and so do the sample networks; new live data is back after midnight UTC.",
} as const;

const DAY_MS = 86_400_000;

/** The UTC day number of a time in ms. */
const dayOf = (ms: number) => Math.floor(ms / DAY_MS);

export class UpstreamBudget {
  readonly options: Readonly<UpstreamBudgetOptions>;
  readonly #client: RateLimiter | null;
  readonly #global: RateLimiter;
  readonly #clientDaily: LruCache<number>;
  readonly #now: () => number;
  readonly #messages: Readonly<Record<BudgetError['meter'], string>>;
  #day: number;
  #usedToday = 0;

  constructor(options: UpstreamBudgetOptions) {
    const now = options.now ?? Date.now;
    this.options = options;
    this.#now = now;
    this.#messages = options.messages ?? BUDGET_MESSAGES;
    this.#client = options.client ? new RateLimiter({ ...options.client, now }) : null;
    this.#global = new RateLimiter({ ...options.global, now });
    // A client's count for today; kept a day, bounded like every other map here.
    this.#clientDaily = new LruCache<number>({ maxBytes: 1 << 20, sizeOf: () => 16, now });
    this.#day = dayOf(now());
  }

  /** Upstream calls made today (UTC), by everyone. */
  get usedToday(): number {
    this.#rollOver();
    return this.#usedToday;
  }

  /**
   * Charges one upstream call to `client`, or throws a BudgetError (and charges nothing). A null
   * client is one the server cannot tell apart from the others: only everyone's meters apply.
   */
  charge(client: string | null): void {
    this.#rollOver();
    const now = this.#now();
    const untilMidnight = Math.max(1, Math.ceil((DAY_MS - (now % DAY_MS)) / 1000));
    if (this.#usedToday >= this.options.daily) {
      throw new BudgetError('daily', 'unavailable', this.#messages.daily, untilMidnight);
    }
    const clientToday = client === null ? 0 : (this.#clientDaily.get(client) ?? 0);
    const { clientDaily } = this.options;
    if (client !== null && clientDaily !== null && clientToday >= clientDaily) {
      throw new BudgetError('client', 'rate-limited', this.#messages.client, untilMidnight);
    }
    if (client !== null && this.#client && this.#client.available(client) < 1) {
      throw new BudgetError(
        'client',
        'rate-limited',
        this.#messages.client,
        this.#client.retryAfter(client),
      );
    }
    if (this.#global.available('all') < 1) {
      throw new BudgetError(
        'global',
        'rate-limited',
        this.#messages.global,
        this.#global.retryAfter('all'),
      );
    }
    this.#global.take('all');
    if (client !== null) {
      this.#client?.take(client);
      this.#clientDaily.set(client, clientToday + 1, DAY_MS - (now % DAY_MS));
    }
    this.#usedToday += 1;
  }

  #rollOver(): void {
    const today = dayOf(this.#now());
    if (today !== this.#day) {
      this.#day = today;
      this.#usedToday = 0;
      this.#clientDaily.clear();
    }
  }
}

/**
 * A daily budget from the variable `name` (default TRANSITLAND_DAILY_BUDGET), else `fallback`;
 * a bad value is `fallback`.
 */
export function dailyBudgetFromEnv(
  env: Record<string, string | undefined>,
  fallback: number,
  name: 'TRANSITLAND_DAILY_BUDGET' | 'GEOAPIFY_DAILY_BUDGET' = 'TRANSITLAND_DAILY_BUDGET',
): number {
  const raw = env[name]?.trim();
  if (!raw || !/^[0-9]{1,9}$/u.test(raw)) return fallback;
  return Number(raw);
}
