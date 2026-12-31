import { describe, expect, it } from 'vitest';
import {
  clearPendingOrder,
  loadPendingOrder,
  PENDING_ORDER_TTL_MS,
  posterFingerprint,
  savePendingOrder,
  type KeyValueStore,
} from './pending-order';

function memoryStore(): KeyValueStore & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

const ORDER_ID = 'AbCdEfGhIjKlMnOpQrStUv';
const NOW = Date.parse('2026-12-31T12:00:00Z');
const WANT = { productId: 'print-a2-matte', poster: 'abcd1234' } as const;

describe('the pending free order', () => {
  it('survives a reload for 24 hours, then is dropped', () => {
    const store = memoryStore();
    savePendingOrder({ orderId: ORDER_ID, ...WANT }, NOW, store);
    expect(loadPendingOrder(WANT, NOW + 60_000, store)?.orderId).toBe(ORDER_ID);
    expect(loadPendingOrder(WANT, NOW + PENDING_ORDER_TTL_MS, store)?.orderId).toBe(ORDER_ID);
    expect(loadPendingOrder(WANT, NOW + PENDING_ORDER_TTL_MS + 1, store)).toBeNull();
    expect(store.items.size).toBe(0);
  });

  it('is not used for another poster or size, and keeps nothing personal', () => {
    const store = memoryStore();
    savePendingOrder({ orderId: ORDER_ID, ...WANT }, NOW, store);
    expect(loadPendingOrder({ ...WANT, poster: 'ffff0000' }, NOW, store)).toBeNull();
    expect(loadPendingOrder({ ...WANT, productId: 'print-a4-matte' }, NOW, store)).toBeNull();
    expect(JSON.parse(store.items.values().next().value ?? '{}')).toEqual({
      orderId: ORDER_ID,
      productId: 'print-a2-matte',
      poster: 'abcd1234',
      savedAt: NOW,
    });
  });

  it('ignores damaged or foreign values, a clock set back, and a cleared order', () => {
    const store = memoryStore();
    store.setItem('transit-life:pending-order', '{not json');
    expect(loadPendingOrder(WANT, NOW, store)).toBeNull();
    store.setItem(
      'transit-life:pending-order',
      JSON.stringify({ orderId: '../x', ...WANT, savedAt: NOW }),
    );
    expect(loadPendingOrder(WANT, NOW, store)).toBeNull();
    savePendingOrder({ orderId: ORDER_ID, ...WANT }, NOW, store);
    expect(loadPendingOrder(WANT, NOW - 1, store)).toBeNull();
    savePendingOrder({ orderId: ORDER_ID, ...WANT }, NOW, store);
    clearPendingOrder(store);
    expect(loadPendingOrder(WANT, NOW, store)).toBeNull();
  });

  it('works with no storage at all, and when storage refuses to save', () => {
    expect(loadPendingOrder(WANT, NOW, null)).toBeNull();
    const full: KeyValueStore = {
      getItem: () => null,
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
      removeItem: () => undefined,
    };
    expect(() => savePendingOrder({ orderId: ORDER_ID, ...WANT }, NOW, full)).not.toThrow();
  });

  it('fingerprints equal posters alike and changed posters apart', () => {
    const poster = { id: 'p1', text: { title: 'Berlin' }, routes: [1, 2] };
    expect(posterFingerprint(poster)).toBe(posterFingerprint(structuredClone(poster)));
    expect(posterFingerprint(poster)).toMatch(/^[0-9a-f]{8}$/u);
    expect(posterFingerprint({ ...poster, text: { title: 'Berlín' } })).not.toBe(
      posterFingerprint(poster),
    );
  });
});
