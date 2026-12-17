import { redirect } from 'next/navigation';

/** Explore grew into Discover; old links keep working. */
export default async function ExplorePage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  redirect(`/${locale}/discover`);
}
