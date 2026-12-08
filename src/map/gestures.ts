// deck.gl hands layer event handlers its gesture events (mjolnir.js, not a direct dependency):
// these helpers read the two things we need from them without trusting their shape.

/** How far the pointer moved since the drag began, in CSS pixels (deltaX, deltaY). */
export function dragDelta(event: unknown): [number, number] {
  if (typeof event !== 'object' || event === null) return [0, 0];
  const dx = 'deltaX' in event && typeof event.deltaX === 'number' ? event.deltaX : 0;
  const dy = 'deltaY' in event && typeof event.deltaY === 'number' ? event.deltaY : 0;
  return [dx, dy];
}

/**
 * Marks the event handled, so deck.gl's map controller does not also pan the map while a label
 * or a stop is dragged (its handlers run after the layer's and skip handled events).
 */
export function stopEvent(event: unknown): void {
  if (typeof event !== 'object' || event === null || !('stopPropagation' in event)) return;
  const stop = event.stopPropagation;
  if (typeof stop === 'function') Reflect.apply(stop, event, []);
}
