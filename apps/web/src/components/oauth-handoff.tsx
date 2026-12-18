'use client';

import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from '../i18n/navigation';
import { api, safeNext, type Session } from '../lib/api';
import { useSession } from '../lib/session';
import { PrimaryLink } from './primary-link';

/**
 * Finishes Google/GitHub sign-in. The API redirects here with a one-time code in
 * the URL fragment; exchanging it from the app sets the session cookie where the
 * app can use it.
 */
export function OAuthHandoff() {
  const t = useTranslations('auth');
  const router = useRouter();
  const { signIn } = useSession();
  const [failed, setFailed] = useState(false);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return; // codes are single-use: never exchange twice
    started.current = true;
    const params = new URLSearchParams(window.location.hash.slice(1));
    const code = params.get('code');
    const next = safeNext(params.get('next'));
    history.replaceState(null, '', window.location.pathname);
    const exchange = async () => {
      if (code === null || code.length < 20) throw new Error('missing code');
      return api<Session>('/v1/auth/oauth/exchange', { method: 'POST', body: { code } });
    };
    exchange().then(
      (session) => {
        signIn(session);
        router.replace(next);
      },
      () => {
        setFailed(true);
      },
    );
  }, [router, signIn]);

  if (!failed) {
    return (
      <p aria-live="polite" className="text-lg font-medium">
        {t('verifyTitle')}
      </p>
    );
  }
  return (
    <div role="alert">
      <h1 className="text-2xl font-semibold tracking-[-0.025em]">{t('oauthFailedTitle')}</h1>
      <p className="mt-3 leading-relaxed text-fg-2">{t('oauthFailedBody')}</p>
      <PrimaryLink href="/sign-in" className="mt-8 w-full">
        {t('tryAgain')}
      </PrimaryLink>
    </div>
  );
}
