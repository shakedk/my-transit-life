# Analytics: what we learn, and how

Owner decisions (2026-12-31): PostHog, EU cloud; cookieless; no IP addresses; a weekly review.

## Questions we want to answer

1. **Funnel:** visit → place chosen → first line → style → export or order. Where do people stop?
2. **Demand:** which places and systems people choose (where to improve data, where to market).
3. **Data gaps:** place searches with no result, modes with no lines, failed loads.
4. **Taste:** which Looks and map styles people pick (to set the defaults).
5. **Output:** export formats and sizes, failures, how long an export takes.
6. **Shop:** orders opened, started, uploaded, redeemed or paid, failed; sizes.
7. **Running cost:** Transitland and Geoapify calls, cache hits and errors (server logs, below).

## How it works

- The browser sends a short, fixed list of events (`src/analytics/events.ts`); nothing else.
  No typed text (the place event uses the chosen result), no posters, no ids of people.
- **Visit id:** random, in the tab's memory only (no cookie, no storage), new on every load. So
  we cannot count returning visitors; we accepted that for no consent banner.
- **Do Not Track / Global Privacy Control:** nothing is sent.
- The browser sends batches to our `/api/events` (every 5 s, and when the page is hidden). The
  server checks each event against the catalog, then forwards it to PostHog's `/batch/` with
  `$process_person_profile: false` and `$geoip_disable: true`. PostHog sees our server, never
  the visitor's IP address or browser. Ad-blockers do not drop first-party calls.
- Off unless `POSTHOG_PROJECT_KEY` is set: the root layout then turns on the browser side.
- Poster events (line added or removed, Look, map style) come from the editor store
  (`src/analytics/editor-events.ts`), not from each button.

## Events

| Event                           | Properties                                                         | Answers |
| ------------------------------- | ------------------------------------------------------------------ | ------- |
| `page_view`                     | page kind (home, editor, order, legal, other), never the path      | 1       |
| `place_selected`                | place name, kind, detail ("Neighbourhood · Berlin, Germany")       | 1, 2    |
| `place_search_empty`            | length of the query only                                           | 3       |
| `lines_empty`                   | mode                                                               | 3       |
| `line_added` / `line_removed`   | mode, system id, number of lines                                   | 1, 2    |
| `look_applied`                  | look id                                                            | 4       |
| `map_style_selected`            | style                                                              | 4       |
| `export_done` / `export_failed` | format, paper, seconds                                             | 1, 5    |
| `order_step`                    | opened, started, uploaded, redeemed, checkout, failed; mode; paper | 6       |
| `data_error`                    | source (area, routes, places)                                      | 3       |

Adding an event: add it to the catalog (both sides check it), then call `track()`.

## Server metrics (no new service)

Cloud Logging log-based metrics on the backend's logs, once deployed:

- `[api]` upstream calls and budget messages per day (Transitland, Geoapify);
- `[shop]` order moves (`order …: a → b`) and failures;
- `[analytics]` PostHog errors.

## Dashboard and review

One PostHog dashboard: the funnel (page_view editor → place_selected → line_added →
export_done or order_step redeemed), top places, top systems, data gaps, Looks and styles,
export failures by paper, order steps. Review it once a week and pick one change from it.

## Retention and privacy

- PostHog project: data retention 12 months; "Discard client IP data" on (belt and braces: we
  send no client IP anyway).
- Privacy Policy: "Usage statistics" (`src/legal/privacy.ts`). A lawyer should confirm that no
  consent is needed in the EU for this set-up.

## Owner tasks

1. PostHog account in the **EU** region (eu.posthog.com), one project.
2. Project settings: turn on "Discard client IP data"; set retention to 12 months.
3. Put the project key in `.env.local` as `POSTHOG_PROJECT_KEY` (and, at deploy, as an App
   Hosting secret).
