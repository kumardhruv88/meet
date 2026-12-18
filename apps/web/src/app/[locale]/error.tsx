'use client';

import { useTranslations } from 'next-intl';
import { useEffect } from 'react';
import { reportError } from '../../lib/monitoring';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations('error');
  useEffect(() => {
    console.error(error);
    reportError(error);
  }, [error]);
  return (
    <main id="main" className="wa-stage flex min-h-dvh flex-col justify-center px-5 sm:px-8">
      <div className="mx-auto w-full max-w-6xl">
        <h1 className="text-3xl font-semibold tracking-[-0.025em]">{t('title')}</h1>
        <p className="mt-3 max-w-[50ch] leading-relaxed text-fg-2">{t('body')}</p>
        <button
          type="button"
          onClick={reset}
          className="mt-8 h-11 rounded-[10px] bg-accent-solid px-5 text-[15px] font-medium text-white hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
        >
          {t('retry')}
        </button>
        {error.digest === undefined ? null : (
          <p className="mt-4 text-[13px] text-fg-3 tabular-nums">
            {t('reference', { digest: error.digest })}
          </p>
        )}
      </div>
    </main>
  );
}
