// /dev/export: the print export's preview page (phase 3, export). A sample poster, the real
// ExportDialog, and a test handle for e2e/export.spec.ts. Sample data only: no API, no key.
// Like /dev/poster: off in production unless TRANSIT_LIFE_DEV_PAGES=1 (the e2e server sets it),
// on in dev (../dev-pages.ts). Search engines are told to skip it.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { devPagesEnabled } from '../dev-pages';
import { ExportPreview } from '@/export/dev/ExportPreview';
import { parsePreviewParams } from '@/poster/dev/params';

export const metadata: Metadata = {
  title: 'Print export (dev) · Transit Life',
  robots: { index: false, follow: false },
};

export const dynamic = 'force-dynamic';

export default async function DevExportPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  if (!devPagesEnabled(process.env)) notFound();
  const params = parsePreviewParams(await searchParams);
  return <ExportPreview params={params} />;
}
