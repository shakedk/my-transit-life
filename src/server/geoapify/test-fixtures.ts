// Test helpers: a Geoapify autocomplete answer in fixtures/. It is synthetic (no key yet), built
// from the documented response shape (apidocs.geoapify.com, address autocomplete, format=json):
// a mix of result types, one repeat and one result with no position. Used only by tests.

import { readFileSync } from 'node:fs';

/** The parsed JSON of the autocomplete fixture. */
export function autocompleteFixture(): unknown {
  return JSON.parse(
    readFileSync(
      new URL('fixtures/autocomplete_kreuzberg_synthetic.json', import.meta.url),
      'utf8',
    ),
  );
}
