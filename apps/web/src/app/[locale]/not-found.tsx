import { getTranslations } from 'next-intl/server';
import { PrimaryLink } from '../../components/primary-link';
import { SiteHeader } from '../../components/site-chrome';

export default async function NotFound() {
  const t = await getTranslations('notFound');
  return (
    <div className="wa-stage flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="main"
        className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-center px-5 pb-24 sm:px-8"
      >
        <p className="text-[clamp(4rem,14vw,9rem)] font-semibold leading-none tracking-[-0.05em] text-white/10 tabular-nums">
          404
        </p>
        <h1 className="mt-4 text-3xl font-semibold tracking-[-0.025em]">{t('title')}</h1>
        <p className="mt-3 max-w-[50ch] leading-relaxed text-fg-2">{t('body')}</p>
        <PrimaryLink href="/" className="mt-8 self-start">
          {t('home')}
        </PrimaryLink>
      </main>
    </div>
  );
}
