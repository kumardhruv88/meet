import type { Metadata } from 'next';
import { DiscoverView } from '../../../components/catalog/discover-view';
import { AppHeader } from '../../../components/home/app-header';
import { RequireAuth } from '../../../components/require-auth';

export const metadata: Metadata = { title: 'Discover', robots: { index: false } };

export default function DiscoverPage() {
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-7xl px-5 pb-24 pt-2 sm:px-8 sm:pt-4">
        <RequireAuth>
          <DiscoverView />
        </RequireAuth>
      </main>
    </div>
  );
}
