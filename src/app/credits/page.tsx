// Who made the data, maps and software that Transit Life uses, with their licenses. Posters
// print the credits their own data needs; this page lists all of them in one place.
import type { Metadata } from 'next';
import { LegalPage } from '@/legal/LegalPage';
import { CREDITS } from '@/legal/credits';

export const metadata: Metadata = { title: 'Credits · Transit Life' };

export default function CreditsPage() {
  return (
    <LegalPage draft={false}>
      <h1>Credits</h1>
      <p>Transit Life is built on the work of many people. Thank you.</p>
      {CREDITS.map((group) => (
        <section key={group.title}>
          <h2>{group.title}</h2>
          <ul>
            {group.items.map((item) => (
              <li key={item.name}>
                <a href={item.url} rel="noopener noreferrer">
                  {item.name}
                </a>
                : {item.text}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </LegalPage>
  );
}
