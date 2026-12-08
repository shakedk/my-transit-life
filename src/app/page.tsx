// Agent C (editor UI) owns this page.
import Link from 'next/link';
import styles from './page.module.css';

export default function Home() {
  return (
    <main className={styles.home}>
      <h1>Transit Life</h1>
      <p>
        Make a poster of your transit line: pick a network, choose routes and stops, style it, and
        export it for print.
      </p>
      <Link className={styles.start} href="/editor">
        Start a poster
      </Link>
    </main>
  );
}
