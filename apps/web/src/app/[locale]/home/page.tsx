import type { Metadata } from 'next';
import { AppHeader } from '../../../components/home/app-header';
import { Dashboard } from '../../../components/home/dashboard';
import { RequireAuth } from '../../../components/require-auth';

export const metadata: Metadata = { title: 'Home', robots: { index: false } };

export default function HomePage() {
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-6xl px-5 pb-24 pt-8 sm:px-8 sm:pt-12">
        <RequireAuth>
          <Dashboard />
        </RequireAuth>
      </main>
    </div>
  );
}
