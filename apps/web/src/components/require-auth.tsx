'use client';

import { useTranslations } from 'next-intl';
import { useEffect, type ReactNode } from 'react';
import { usePathname, useRouter } from '../i18n/navigation';
import { useSession } from '../lib/session';

/** Client gate for signed-in pages: the session lives in the browser (refresh cookie on the API). */
export function RequireAuth({ children }: { children: ReactNode }) {
  const t = useTranslations('auth');
  const { state } = useSession();
  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    if (state.status === 'signedOut')
      router.replace(`/sign-in?next=${encodeURIComponent(pathname)}`);
  }, [state.status, router, pathname]);

  if (state.status !== 'signedIn') {
    return (
      <p aria-live="polite" className="text-fg-3">
        {t('checking')}
      </p>
    );
  }
  return children;
}
