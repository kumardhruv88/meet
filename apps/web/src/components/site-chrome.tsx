import { getTranslations } from 'next-intl/server';
import { Link } from '../i18n/navigation';
import { LocaleSwitch } from './locale-switch';

export function Wordmark() {
  return (
    <span
      translate="no"
      className="flex items-center gap-2 text-[17px] font-semibold tracking-[-0.02em] text-fg-1"
    >
      <span aria-hidden className="grid size-6 place-items-center rounded-[7px] bg-accent">
        <span className="ml-0.5 size-0 border-y-[5px] border-l-[8px] border-y-transparent border-l-white" />
      </span>
      WatchAlong
    </span>
  );
}

export async function SiteHeader() {
  const t = await getTranslations('nav');
  return (
    <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
      <Link
        href="/"
        aria-label={t('home')}
        className="rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
      >
        <Wordmark />
      </Link>
      <nav className="flex items-center gap-2">
        <Link
          href="/guide"
          className="hidden rounded-[10px] px-3 py-2 text-sm font-medium text-fg-2 hover:text-fg-1 sm:inline-flex focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t('guide')}
        </Link>
        <LocaleSwitch />
        <Link
          href="/sign-in"
          className="rounded-[10px] border border-white/12 bg-white/[0.06] px-4 py-2 text-sm font-medium text-fg-1 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t('signIn')}
        </Link>
      </nav>
    </header>
  );
}

export async function SiteFooter() {
  const t = await getTranslations('footer');
  return (
    <footer className="mx-auto flex w-full max-w-6xl flex-col gap-2 border-t border-white/[0.06] px-5 py-8 text-sm text-fg-3 sm:flex-row sm:items-center sm:justify-between sm:px-8">
      <Wordmark />
      <p>{t('tagline')}</p>
      <nav className="flex items-center gap-4">
        <Link href="/privacy" className="hover:text-fg-1">
          {t('privacy')}
        </Link>
        <Link href="/terms" className="hover:text-fg-1">
          {t('terms')}
        </Link>
        <span>{t('rights', { year: new Date().getFullYear() })}</span>
      </nav>
    </footer>
  );
}
