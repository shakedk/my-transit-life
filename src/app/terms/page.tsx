import type { Metadata } from 'next';
import { LegalPage } from '@/legal/LegalPage';
import { Markdown } from '@/legal/markdown';
import { TERMS } from '@/legal/terms';

// A draft: search engines must not list it until a lawyer checks it.
export const metadata: Metadata = {
  title: 'Terms of Use · Transit Life',
  robots: { index: false, follow: false },
};

export default function TermsPage() {
  return (
    <LegalPage draft>
      <Markdown text={TERMS} />
    </LegalPage>
  );
}
