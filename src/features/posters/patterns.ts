/** How a poster stores which patterns (route variants) it shows. */
export type PatternSelection = Record<string, { toDisplay: boolean }>;

/**
 * Reads the stored selection. Older saves nested the value
 * (`{ toDisplay: { toDisplay: false } }`), which read as "shown"; this
 * unwraps it.
 */
export function readPatternSelection(stored: unknown): PatternSelection {
  if (typeof stored !== "object" || stored === null) return {};
  const result: PatternSelection = {};
  for (const [patternId, entry] of Object.entries(stored)) {
    let value: unknown = (entry as { toDisplay?: unknown } | null)?.toDisplay;
    while (
      typeof value === "object" &&
      value !== null &&
      "toDisplay" in value
    ) {
      value = (value as { toDisplay: unknown }).toDisplay;
    }
    result[patternId] = { toDisplay: value === true };
  }
  return result;
}
