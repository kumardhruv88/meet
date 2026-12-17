import type { Metadata } from 'next';
import { HomeWelcome } from '../../../components/home-welcome';
import { RequireAuth } from '../../../components/require-auth';
import { SiteHeader } from '../../../components/site-chrome';

export const metadata: Metadata = { title: 'Home', robots: { index: false } };

export default function HomePage() {
  return (
    <div className="wa-stage min-h-dvh">
      <SiteHeader />
      <main id="main" className="mx-auto max-w-6xl px-5 pb-24 pt-12 sm:px-8 sm:pt-20">
        <RequireAuth>
          <HomeWelcome />
        </RequireAuth>
      </main>
    </div>
  );
}
