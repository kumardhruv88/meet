import { RoomSlug } from '@watchalong/protocol';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { AppHeader } from '../../../../components/home/app-header';
import { PreJoinClient } from '../../../../components/prejoin/prejoin-client';

export const metadata: Metadata = {
  title: 'Join room',
  robots: { index: false },
  referrer: 'no-referrer',
};

export default async function RoomPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  if (!RoomSlug.safeParse(slug).success) notFound();
  return (
    <div className="wa-stage min-h-dvh">
      <AppHeader />
      <main id="main" className="mx-auto max-w-6xl px-4 pb-20 pt-4 sm:px-8 sm:pt-8">
        <PreJoinClient key={slug} slug={slug} />
      </main>
    </div>
  );
}
