// The built-in stickers: simple SVGs we drew ourselves, in public/stickers/<id>.svg. The renderer
// draws them with <img>/drawImage, never inline, and mirrors a flipped one (`flipX`) itself.
// The first sixteen also ship mirrored as <id>-flipped.svg: posters from schema version 1, which
// flipped a sticker by switching to that file, still use them. Newer stickers need no such copy.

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
  // Places and landmarks (generic, none of them a real building).
  { id: 'heart-pin', label: 'We met here' },
  { id: 'school', label: 'School' },
  { id: 'church', label: 'Church' },
  { id: 'castle', label: 'Castle' },
  { id: 'tower', label: 'Tower' },
  { id: 'bridge', label: 'Bridge' },
  { id: 'lighthouse', label: 'Lighthouse' },
  { id: 'ferris-wheel', label: 'Ferris wheel' },
  { id: 'bench', label: 'Park bench' },
  { id: 'ferry', label: 'Ferry' },
  // Moments and things.
  { id: 'ring', label: 'Ring' },
  { id: 'cake', label: 'Birthday cake' },
  { id: 'gift', label: 'Gift' },
  { id: 'music', label: 'Music' },
  { id: 'book', label: 'Book' },
  { id: 'coffee-to-go', label: 'Coffee to go' },
  { id: 'suitcase', label: 'Suitcase' },
  { id: 'umbrella', label: 'Umbrella' },
  { id: 'moon', label: 'Moon' },
  { id: 'paw', label: 'Paw print' },
];

const FLIPPED = '-flipped';

/** The sticker's name for lists and labels ("Heart", "Heart (flipped)"). */
export function builtinLabel(id: string): string {
  const flipped = id.endsWith(FLIPPED);
  const base = flipped ? id.slice(0, -FLIPPED.length) : id;
  const label = BUILTIN_STICKERS.find((s) => s.id === base)?.label ?? base;
  return flipped ? `${label} (flipped)` : label;
}

export { builtinStickerUrl };
