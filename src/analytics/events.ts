// The analytics events (docs/v2/ANALYTICS.md): the only things we ever send. Each event has a
// fixed name and a small, checked set of properties: no free text the user typed (place names
// come from the place search's result, not the typed query), no ids of people, no addresses.
// The browser builds them with track(); the server checks them again before it forwards them.

import { z } from 'zod';
import { routeModeSchema } from '@/domain/network';

const short = (max: number) => z.string().max(max);
const MODES = routeModeSchema;

export const analyticsEventSchema = z.discriminatedUnion('name', [
  z.object({
    name: z.literal('page_view'),
    props: z.object({ page: z.enum(['home', 'editor', 'order', 'legal', 'other']) }),
  }),
  z.object({
    name: z.literal('place_selected'),
    // From the chosen result (name, "Neighbourhood · Berlin, Germany"), never the typed text.
    props: z.object({ place: short(80), kind: short(24), detail: short(120) }),
  }),
  z.object({
    name: z.literal('place_search_empty'),
    props: z.object({ length: z.int().min(0).max(80) }),
  }),
  z.object({ name: z.literal('lines_empty'), props: z.object({ mode: MODES }) }),
  z.object({
    name: z.literal('line_added'),
    props: z.object({ mode: MODES, system: short(120), lines: z.int().min(0).max(500) }),
  }),
  z.object({ name: z.literal('line_removed'), props: z.object({ mode: MODES }) }),
  z.object({ name: z.literal('look_applied'), props: z.object({ look: short(40) }) }),
  z.object({ name: z.literal('map_style_selected'), props: z.object({ style: short(40) }) }),
  z.object({
    name: z.literal('export_done'),
    props: z.object({
      format: short(16),
      paper: short(8),
      seconds: z.number().min(0).max(3600),
    }),
  }),
  z.object({
    name: z.literal('export_failed'),
    props: z.object({ format: short(16), paper: short(8) }),
  }),
  z.object({
    name: z.literal('order_step'),
    props: z.object({
      step: z.enum(['opened', 'started', 'uploaded', 'redeemed', 'checkout', 'failed']),
      mode: z.enum(['paid', 'free']),
      paper: short(8).nullable(),
    }),
  }),
  z.object({
    name: z.literal('data_error'),
    props: z.object({ source: z.enum(['area', 'routes', 'places']), code: short(32) }),
  }),
]);
export type AnalyticsEvent = z.infer<typeof analyticsEventSchema>;

/** The most events in one batch. */
export const MAX_BATCH = 20;

/** What the browser sends to /api/events. */
export const analyticsBatchSchema = z.strictObject({
  /** A random id for this tab's visit, kept only in memory (no cookie, no storage). */
  visit: z.uuid(),
  events: z
    .array(z.object({ event: analyticsEventSchema, at: z.iso.datetime() }))
    .min(1)
    .max(MAX_BATCH),
});
export type AnalyticsBatch = z.infer<typeof analyticsBatchSchema>;
