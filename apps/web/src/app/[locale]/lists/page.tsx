import type { Metadata } from 'next';
import { AppHeader } from '../../../components/home/app-header';
import { RequireAuth } from '../../../components/require-auth';
import { ListsView } from '../../../components/watchlist/lists-view';

export const metadata: Metadata = { title: 'Your lists', robots: { index: false } };

export default function ListsPage() {
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-4xl px-5 pb-24 pt-6 sm:px-8 sm:pt-10">
        <RequireAuth>
          <ListsView />
        </RequireAuth>
      </main>
    </div>
  );
}
