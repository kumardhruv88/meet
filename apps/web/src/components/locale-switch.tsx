'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '../i18n/navigation';

/** Switches between English and Hindi on the same page. */
export function LocaleSwitch() {
  const t = useTranslations('nav');
  const locale = useLocale();
  const pathname = usePathname();
  const next = locale === 'en' ? 'hi' : 'en';
  return (
    <Link
      href={pathname}
      locale={next}
      hrefLang={next}
      lang={next}
      aria-label={`${t('language')}: ${t('switchTo')}`}
      className="rounded-md px-2.5 py-1.5 text-sm text-fg-2 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {t('switchTo')}
    </Link>
  );
}
