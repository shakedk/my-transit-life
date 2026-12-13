// /dev/poster: the renderer's preview page (agent B, map and render). Every layout with a bundled
// sample network, so the renderer can be seen and tested without the editor (e2e/map.spec.ts
// uses it). It shows only bundled sample data, calls no API and needs no key.
// Off in production unless TRANSIT_LIFE_DEV_PAGES=1 (the e2e server sets it); on in dev
// (../dev-pages.ts). Search engines are told to skip it.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { devPagesEnabled } from '../dev-pages';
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
  if (!devPagesEnabled(process.env)) notFound();
  const params = parsePreviewParams(await searchParams);
  return <PosterPreview params={params} />;
}
