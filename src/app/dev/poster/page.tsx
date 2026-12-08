// /dev/poster: the renderer's preview page (agent B, map and render). Every layout with a bundled
// sample network, so the renderer can be seen and tested without the editor (e2e/map.spec.ts
// uses it). It shows only bundled sample data, calls no API and needs no key.
// It is on in every build (the e2e tests run against the production build); set
// TRANSIT_LIFE_HIDE_DEV_PAGES=1 at run time to turn it off. Search engines are told to skip it.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { parsePreviewParams } from '@/poster/dev/params';
import { PosterPreview } from '@/poster/dev/PosterPreview';

export const metadata: Metadata = {
  title: 'Poster preview (dev) · Transit Life',
  robots: { index: false, follow: false },
};

// Read the flag and the query at request time.
export const dynamic = 'force-dynamic';

export default async function DevPosterPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (process.env['TRANSIT_LIFE_HIDE_DEV_PAGES'] === '1') notFound();
  const params = parsePreviewParams(await searchParams);
  return <PosterPreview params={params} />;
}
