// The built-in stickers: simple SVGs we drew ourselves, in public/stickers/<id>.svg. Each also
// ships mirrored as <id>-flipped.svg, so "flip" works for built-ins without a schema field: it
// swaps the id (see flipBuiltinId). The renderer draws them with <img>/drawImage, never inline.

import { builtinStickerUrl } from '@/domain/stickers';

export interface BuiltinSticker {
  id: string;
  label: string;
}

export const BUILTIN_STICKERS: readonly BuiltinSticker[] = [
  { id: 'heart', label: 'Heart' },
  { id: 'star', label: 'Star' },
  { id: 'pin', label: 'Map pin' },
  { id: 'home', label: 'Home' },
  { id: 'office', label: 'Office building' },
  { id: 'coffee', label: 'Coffee cup' },
  { id: 'train', label: 'Train' },
  { id: 'tram', label: 'Tram' },
  { id: 'bus', label: 'Bus' },
  { id: 'bike', label: 'Bicycle' },
  { id: 'plane', label: 'Plane' },
  { id: 'anchor', label: 'Anchor' },
  { id: 'tree', label: 'Tree' },
  { id: 'sun', label: 'Sun' },
  { id: 'camera', label: 'Camera' },
  { id: 'flag', label: 'Flag' },
];

const FLIPPED = '-flipped';

/** The id of the mirrored version (and back). */
export function flipBuiltinId(id: string): string {
  return id.endsWith(FLIPPED) ? id.slice(0, -FLIPPED.length) : `${id}${FLIPPED}`;
}

/** The sticker's name for lists and labels ("Heart", "Heart (flipped)"). */
export function builtinLabel(id: string): string {
  const flipped = id.endsWith(FLIPPED);
  const base = flipped ? id.slice(0, -FLIPPED.length) : id;
  const label = BUILTIN_STICKERS.find((s) => s.id === base)?.label ?? base;
  return flipped ? `${label} (flipped)` : label;
}

export { builtinStickerUrl };
