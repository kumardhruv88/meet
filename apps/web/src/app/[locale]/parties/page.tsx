import type { Metadata } from 'next';
import { AppHeader } from '../../../components/home/app-header';
import { PartiesView } from '../../../components/parties/parties-view';
import { RequireAuth } from '../../../components/require-auth';

export const metadata: Metadata = { title: 'Watch parties', robots: { index: false } };

export default function PartiesPage() {
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-5xl px-5 pb-24 pt-6 sm:px-8 sm:pt-10">
        <RequireAuth>
          <PartiesView />
        </RequireAuth>
      </main>
    </div>
  );
}
