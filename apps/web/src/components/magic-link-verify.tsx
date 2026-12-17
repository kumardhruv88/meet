'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../i18n/navigation';
import { api, type Session } from '../lib/api';
import { useSession } from '../lib/session';
import { PrimaryLink } from './primary-link';

class MissingToken extends Error {}

/** Reads the one-time token from the URL fragment (never sent to servers or logs) and exchanges it. */
export function MagicLinkVerify() {
  const t = useTranslations('auth');
  const router = useRouter();
  const { signIn } = useSession();
  const [failure, setFailure] = useState<'missing' | 'invalid' | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // tokens are single-use: never verify twice
    started.current = true;
    const token = new URLSearchParams(window.location.hash.slice(1)).get('token');
    history.replaceState(null, '', window.location.pathname);
    const verify = async () => {
      if (token === null || token.length < 20) throw new MissingToken();
      return api<Session>('/v1/auth/magic-link/verify', { method: 'POST', body: { token } });
    };
    verify().then(
      (session) => {
        signIn(session);
        router.replace('/home');
      },
      (error: unknown) => {
        setFailure(error instanceof MissingToken ? 'missing' : 'invalid');
      },
    );
  }, [router, signIn]);

  if (failure === null) {
    return (
      <p aria-live="polite" className="text-lg font-medium">
        {t('verifyTitle')}
      </p>
    );
  }
  return (
    <div role="alert">
      <h1 className="text-2xl font-semibold tracking-[-0.025em]">{t('verifyFailedTitle')}</h1>
      <p className="mt-3 leading-relaxed text-fg-2">
        {failure === 'missing' ? t('missingToken') : t('verifyFailedBody')}
      </p>
      <PrimaryLink href="/sign-in" className="mt-8 w-full">
        {t('requestNew')}
      </PrimaryLink>
    </div>
  );
}
