// The shop's license rule: a print may be sold unless a system's data license says no to
// commercial use or derived products. Unknown counts as allowed: the owner's decision
// (2026-12-31: "just allow, it's public data"). The server checks it again at order time with
// fresh network answers.

import type { SaleUse } from '@/domain/network';

export interface LicensedSystem {
  name: string;
  /** Missing: not read yet (a search result). Counts as unknown, which is allowed. */
  saleUse?: SaleUse | undefined;
}

/** Why prints of a poster with these systems cannot be sold, or null when they can. */
export function saleProblem(systems: readonly LicensedSystem[]): string | null {
  if (systems.length === 0) return 'Add lines to the poster first.';
  const forbidden = systems.filter((s) => s.saleUse === 'forbidden').map((s) => s.name);
  if (forbidden.length > 0) {
    return `Prints of this poster can't be sold: the data license of ${list(forbidden)} does not allow it. You can still download the poster for yourself.`;
  }
  return null;
}

function list(names: readonly string[]): string {
  const unique = [...new Set(names)];
  if (unique.length === 1) return unique[0] ?? '';
  return `${unique.slice(0, -1).join(', ')} and ${unique.at(-1) ?? ''}`;
}
