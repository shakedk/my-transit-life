import type { Metadata } from 'next';
import { connection } from 'next/server';
import type { ReactNode } from 'react';
import { Analytics } from '@/analytics/Analytics';
import { analyticsEnabled } from '@/server/analytics';
import '@/fonts/load-fonts';
import './globals.css';

export const metadata: Metadata = {
  title: 'Transit Life',
  description:
    'Make a poster of your transit line: pick a network, routes and stops, then style it.',
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Every page renders per request, so Next can put this request's CSP nonce on its inline
  // scripts (src/proxy.ts, src/security/headers.ts). The pages are small client-side shells.
  await connection();
  return (
    <html lang="en">
      <body>
        {children}
        {/* Analytics only when this server forwards it (docs/v2/ANALYTICS.md). */}
        <Analytics enabled={analyticsEnabled()} />
      </body>
    </html>
  );
}
