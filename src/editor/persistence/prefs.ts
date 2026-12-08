// Small per-browser preferences: the networks used recently (IndexedDB), and which poster this
// tab is editing (sessionStorage, so a reload reopens it and a new tab starts fresh).

import { get, set } from 'idb-keyval';
import { z } from 'zod';
import { localIdSchema } from '@/domain/ids';
import { networkSummarySchema, type NetworkSummary } from '@/domain/network';
import { prefsStore } from './db';

const RECENT_KEY = 'recent-networks';
export const RECENT_LIMIT = 6;

/** Recently used networks, newest first. Unreadable data counts as none. */
export async function recentNetworks(): Promise<NetworkSummary[]> {
  try {
    const parsed = z
      .array(networkSummarySchema)
      .max(RECENT_LIMIT * 2)
      .safeParse(await get(RECENT_KEY, prefsStore()));
    return parsed.success ? parsed.data.slice(0, RECENT_LIMIT) : [];
  } catch {
    return [];
  }
}

/** Puts a network at the top of the recent list. */
export async function rememberNetwork(network: NetworkSummary): Promise<NetworkSummary[]> {
  const others = (await recentNetworks()).filter(
    (n) => !(n.id === network.id && n.source === network.source),
  );
  const next = [network, ...others].slice(0, RECENT_LIMIT);
  try {
    await set(RECENT_KEY, next, prefsStore());
  } catch {
    // Not remembering a recent network is harmless.
  }
  return next;
}

const SESSION_KEY = 'transit-life.current-poster';

/** The poster this tab was editing, if any. */
export function currentPosterId(): string | null {
  try {
    const parsed = localIdSchema.safeParse(window.sessionStorage.getItem(SESSION_KEY));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function setCurrentPosterId(id: string | null): void {
  try {
    if (id === null) window.sessionStorage.removeItem(SESSION_KEY);
    else window.sessionStorage.setItem(SESSION_KEY, id);
  } catch {
    // Without sessionStorage a reload starts a new poster; the old one is still saved.
  }
}
