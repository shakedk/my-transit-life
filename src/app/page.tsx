// Agent C (editor UI) owns this page: the landing hero and the user's saved posters.
import Link from 'next/link';
import { HeroArt } from '@/editor/home/HeroArt';
import { SavedPosters } from '@/editor/home/SavedPosters';
import { Icon } from '@/editor/ui/Icon';
import { Logo } from '@/editor/ui/Logo';
import { LEGAL_LINKS } from '@/legal/LegalPage';
import theme from '@/editor/ui/theme.module.css';
import styles from './page.module.css';

const STEPS = [
  { title: 'Find your place', body: 'A city, a borough or a neighbourhood.' },
  { title: 'Pick lines and stops', body: 'Mix systems. Lines that share track run side by side.' },
  { title: 'Make it yours', body: 'Layout, colors, fonts, labels and stickers.' },
  { title: 'Print it', body: 'High-resolution export, from A4 up to A0.' },
];

export default function Home() {
  return (
    <div className={`${theme.theme} ${styles.page}`}>
      <header className={styles.nav}>
        <Link href="/" className={styles.brand} aria-label="Transit Life home">
          <Logo size={30} />
          <span>Transit Life</span>
        </Link>
        <nav aria-label="Main" className={styles.navLinks}>
          <a href="#my-posters-section" className={styles.navLink}>
            My posters
          </a>
          <Link href="/editor" className={styles.navButton}>
            Open editor
          </Link>
        </nav>
      </header>

      <main>
        <section className={styles.hero}>
          <div className={styles.heroText}>
            <h1 className={styles.heading}>
              <span className={styles.eyebrow}>Transit Life</span>
              <span className={styles.headline}>Your everyday line, made into a poster.</span>
            </h1>
            <p className={styles.lead}>
              Find your place, pick the lines and stops that matter to you, style it, and print it:
              from A4 to A0, right in your browser.
            </p>
            <div className={styles.ctas}>
              <Link href="/editor?new=1" className={styles.cta}>
                Make a poster
                <Icon name="chevronRight" size={18} />
              </Link>
              <a href="#my-posters-section" className={styles.ctaGhost}>
                See my posters
              </a>
            </div>
            <p className={styles.small}>No account needed. Your posters stay in this browser.</p>
          </div>
          <div className={styles.heroArt}>
            <HeroArt />
          </div>
        </section>

        <ol className={styles.steps} aria-label="How it works">
          {STEPS.map((step, i) => (
            <li key={step.title} className={styles.step}>
              <span className={styles.stepNumber} aria-hidden="true">
                {i + 1}
              </span>
              <span className={styles.stepTitle}>{step.title}</span>
              <span className={styles.stepBody}>{step.body}</span>
            </li>
          ))}
        </ol>

        <SavedPosters />
      </main>

      <footer className={styles.footer}>
        <span>Transit Life</span>
        <span>Map data © OpenStreetMap contributors · Transit data via Transitland</span>
        <nav aria-label="Legal" className={styles.footerLinks}>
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
