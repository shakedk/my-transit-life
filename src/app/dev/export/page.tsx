// /dev/export: the print export's preview page (phase 3, export). A sample poster, the real
// ExportDialog, and a test handle for e2e/export.spec.ts. Sample data only: no API, no key.
// Like /dev/poster it is on in every build (e2e runs the production build); set
// TRANSIT_LIFE_HIDE_DEV_PAGES=1 at run time to turn it off. Search engines are told to skip it.

import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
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
  if (process.env['TRANSIT_LIFE_HIDE_DEV_PAGES'] === '1') notFound();
  const params = parsePreviewParams(await searchParams);
  return <ExportPreview params={params} />;
}
