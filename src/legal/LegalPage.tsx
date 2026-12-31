// The frame of the Terms, Privacy and Credits pages: the site's header, a "draft" notice while a
// lawyer has not checked the text, and links between the three pages.

import Link from 'next/link';
import type { ReactNode } from 'react';
import { Logo } from '@/editor/ui/Logo';
import theme from '@/editor/ui/theme.module.css';
import styles from './LegalPage.module.css';

export const LEGAL_LINKS = [
  { href: '/terms', label: 'Terms of Use' },
  { href: '/privacy', label: 'Privacy Policy' },
  { href: '/credits', label: 'Credits' },
] as const;

export function LegalPage({ draft, children }: { draft: boolean; children: ReactNode }) {
  return (
    <div className={`${theme.theme} ${styles.page}`}>
      <header className={styles.nav}>
        <Link href="/" className={styles.brand} aria-label="Transit Life home">
          <Logo size={26} />
          <span>Transit Life</span>
        </Link>
      </header>
      <main className={styles.main}>
        {draft ? (
          <p className={styles.draft} role="note">
            Draft. A lawyer has not checked this text yet, and it is not in force.
          </p>
        ) : null}
        <article className={styles.article}>{children}</article>
      </main>
      <footer className={styles.footer}>
        <nav aria-label="Legal">
          {LEGAL_LINKS.map((link) => (
            <Link key={link.href} href={link.href}>
              {link.label}
            </Link>
          ))}
        </nav>
      </footer>
    </div>
  );
}
