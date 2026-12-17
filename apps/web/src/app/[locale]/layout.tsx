import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import { notFound } from 'next/navigation';
import { NextIntlClientProvider, hasLocale } from 'next-intl';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { routing } from '../../i18n/routing';
import { SessionProvider } from '../../lib/session';
import '../globals.css';

// Self-hosted at build time by next/font: no request to Google at runtime.
const inter = Inter({ subsets: ['latin'], variable: '--font-sans', display: 'swap' });

export const viewport: Viewport = { themeColor: '#0b0607', colorScheme: 'dark' };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ locale: string }>;
}): Promise<Metadata> {
  const { locale } = await params;
  const t = await getTranslations({ locale, namespace: 'meta' });
  return {
    title: { default: t('title'), template: '%s · WatchAlong' },
    description: t('description'),
    alternates: { languages: { en: '/', hi: '/hi' } },
  };
}

export default async function LocaleLayout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  const skip = (await getTranslations({ locale, namespace: 'nav' }))('skip');

  return (
    <html lang={locale} className={inter.variable}>
      <body className="min-h-dvh bg-bg font-sans text-fg-1 antialiased">
        <a
          href="#main"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-[8px] focus:bg-accent-solid focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-white"
        >
          {skip}
        </a>
        <NextIntlClientProvider>
          <SessionProvider>{children}</SessionProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
