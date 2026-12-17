import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { TitleView } from '../../../../components/catalog/title-view';
import { AppHeader } from '../../../../components/home/app-header';
import { RequireAuth } from '../../../../components/require-auth';

export const metadata: Metadata = { title: 'Title', robots: { index: false } };

export default async function TitlePage({ params }: { params: Promise<{ key: string }> }) {
  const { key } = await params;
  if (!/^(movie|tv)-\d{1,10}$/.test(key)) notFound();
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-6xl px-5 pb-24 pt-8 sm:px-8 sm:pt-12">
        <RequireAuth>
          <TitleView key={key} titleKey={key} />
        </RequireAuth>
      </main>
    </div>
  );
}
