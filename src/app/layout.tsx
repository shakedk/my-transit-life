import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '@/fonts/load-fonts';
import './globals.css';

export const metadata: Metadata = {
  title: 'Transit Life',
  description:
    'Make a poster of your transit line: pick a network, routes and stops, then style it.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
