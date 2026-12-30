import type { Metadata } from 'next';
import { LegalPage } from '@/legal/LegalPage';
import { Markdown } from '@/legal/markdown';
import { PRIVACY } from '@/legal/privacy';

// A draft: search engines must not list it until a lawyer checks it.
export const metadata: Metadata = {
  title: 'Privacy Policy · Transit Life',
  robots: { index: false, follow: false },
};

export default function PrivacyPage() {
  return (
    <LegalPage draft>
      <Markdown text={PRIVACY} />
    </LegalPage>
  );
}
