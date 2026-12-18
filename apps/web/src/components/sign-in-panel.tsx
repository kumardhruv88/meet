'use client';

import { useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { useEffect, useId, useState, type SubmitEvent } from 'react';
import { useRouter } from '../i18n/navigation';
import { api, ApiError, formText, oauthStartUrl, safeNext, type Session } from '../lib/api';
import { useSession } from '../lib/session';
import { fieldClass, primaryButtonClass, secondaryButtonClass } from './auth-shell';

type Pending = 'email' | 'guest' | null;

export function SignInPanel() {
  const t = useTranslations('auth');
  const router = useRouter();
  const next = safeNext(useSearchParams().get('next'));
  const { state, signIn } = useSession();
  const id = useId();
  const [pending, setPending] = useState<Pending>(null);
  const [providers, setProviders] = useState({ google: false, github: false });
  useEffect(() => {
    api<{ google: boolean; github: boolean }>('/v1/auth/providers').then(setProviders, () => {
      // Without the list, keep the one-click buttons hidden; email and guest still work.
    });
  }, []);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [error, setError] = useState<{ field: 'email' | 'guest'; message: string } | null>(null);

  // Already signed in (e.g. back button): go straight on.
  useEffect(() => {
    if (state.status === 'signedIn') router.replace(next);
  }, [state.status, router, next]);

  async function submit(field: 'email' | 'guest', run: () => Promise<void>) {
    setPending(field);
    setError(null);
    try {
      await run();
    } catch (err) {
      const message = err instanceof ApiError ? err.message : t('verifyFailedBody');
      setError({ field, message });
    } finally {
      setPending(null);
    }
  }

  function onEmail(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const email = formText(event.currentTarget, 'email');
    void submit('email', async () => {
      await api('/v1/auth/magic-link', { method: 'POST', body: { email } });
      setSentTo(email);
    });
  }

  function onGuest(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = formText(event.currentTarget, 'displayName');
    void submit('guest', async () => {
      const session = await api<Session>('/v1/auth/guest', {
        method: 'POST',
        body: { displayName },
      });
      signIn(session);
      router.replace(next);
    });
  }

  if (sentTo !== null) {
    return (
      <div aria-live="polite">
        <h1 className="text-2xl font-semibold tracking-[-0.025em]">{t('emailSentTitle')}</h1>
        <p className="mt-3 leading-relaxed text-fg-2 break-words">
          {t('emailSentBody', { email: sentTo })}
        </p>
        <button
          type="button"
          onClick={() => {
            setSentTo(null);
          }}
          className={`${secondaryButtonClass} mt-8`}
        >
          {t('emailDifferent')}
        </button>
      </div>
    );
  }

  const emailError = error?.field === 'email' ? error.message : null;
  const guestError = error?.field === 'guest' ? error.message : null;

  return (
    <>
      <h1 className="text-2xl font-semibold tracking-[-0.025em] text-balance">{t('title')}</h1>
      <p className="mt-2 leading-relaxed text-fg-2">{t('lead')}</p>

      <form onSubmit={onEmail} className="mt-7 grid gap-3">
        <label htmlFor={`${id}-email`} className="text-sm font-medium text-fg-1">
          {t('emailLabel')}
        </label>
        <input
          id={`${id}-email`}
          name="email"
          type="email"
          required
          autoComplete="email"
          inputMode="email"
          spellCheck={false}
          placeholder={t('emailPlaceholder')}
          aria-invalid={emailError !== null}
          aria-describedby={`${id}-email-error`}
          className={fieldClass}
        />
        <p
          id={`${id}-email-error`}
          role="alert"
          className="min-h-0 text-[13px] text-accent empty:hidden"
        >
          {emailError}
        </p>
        <button type="submit" disabled={pending !== null} className={primaryButtonClass}>
          {pending === 'email' ? t('emailSending') : t('emailSubmit')}
        </button>
      </form>

      {providers.google || providers.github ? (
        <>
          <div className="my-6 flex items-center gap-3 text-[13px] text-fg-3" aria-hidden>
            <span className="h-px flex-1 bg-white/10" />
            {t('or')}
            <span className="h-px flex-1 bg-white/10" />
          </div>
          <div className="grid gap-3">
            {providers.google ? (
              <a href={oauthStartUrl('google', next)} className={secondaryButtonClass}>
                <GoogleMark />
                {t('google')}
              </a>
            ) : null}
            {providers.github ? (
              <a href={oauthStartUrl('github', next)} className={secondaryButtonClass}>
                <GitHubMark />
                {t('github')}
              </a>
            ) : null}
          </div>
        </>
      ) : null}

      <form onSubmit={onGuest} className="mt-8 grid gap-3 border-t border-white/[0.07] pt-6">
        <h2 className="font-medium">{t('guestTitle')}</h2>
        <p className="-mt-1 text-sm leading-relaxed text-fg-2">{t('guestBody')}</p>
        <label htmlFor={`${id}-guest`} className="sr-only">
          {t('guestLabel')}
        </label>
        <div className="flex gap-2">
          <input
            id={`${id}-guest`}
            name="displayName"
            required
            maxLength={50}
            autoComplete="nickname"
            placeholder={t('guestPlaceholder')}
            aria-invalid={guestError !== null}
            aria-describedby={`${id}-guest-error`}
            className={fieldClass}
          />
          <button
            type="submit"
            disabled={pending !== null}
            className="h-11 shrink-0 rounded-[10px] border border-white/10 px-4 text-sm font-medium text-fg-1 transition-colors hover:bg-white/[0.08] disabled:cursor-progress disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {pending === 'guest' ? t('guestJoining') : t('guestSubmit')}
          </button>
        </div>
        <p id={`${id}-guest-error`} role="alert" className="text-[13px] text-accent empty:hidden">
          {guestError}
        </p>
      </form>
    </>
  );
}

function GoogleMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px]">
      <path
        fill="#4285F4"
        d="M22.6 12.3c0-.8-.1-1.5-.2-2.3H12v4.3h6a5 5 0 0 1-2.2 3.4v2.8h3.6c2-1.9 3.2-4.7 3.2-8.2Z"
      />
      <path
        fill="#34A853"
        d="M12 23c3 0 5.5-1 7.4-2.7l-3.6-2.8c-1 .7-2.3 1.1-3.8 1.1-2.9 0-5.4-2-6.3-4.6H2v2.9A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.7 14c-.2-.7-.4-1.4-.4-2s.1-1.4.4-2V7.1H2a11 11 0 0 0 0 9.8L5.7 14Z"
      />
      <path
        fill="#EA4335"
        d="M12 5.4c1.6 0 3.1.6 4.2 1.7l3.2-3.2A11 11 0 0 0 2 7.1L5.7 10c.9-2.6 3.4-4.6 6.3-4.6Z"
      />
    </svg>
  );
}

function GitHubMark() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="size-[18px] fill-current">
      <path d="M12 .5a11.5 11.5 0 0 0-3.6 22.4c.6.1.8-.3.8-.6v-2c-3.2.7-3.9-1.5-3.9-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.2.1 1.8 1.2 1.8 1.2 1 1.8 2.8 1.3 3.5 1 .1-.8.4-1.3.7-1.6-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.5-2.3 1.2-3.1-.1-.3-.5-1.5.1-3.1 0 0 1-.3 3.2 1.2a11 11 0 0 1 5.8 0c2.2-1.5 3.2-1.2 3.2-1.2.6 1.6.2 2.8.1 3.1.8.8 1.2 1.9 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .3.2.7.8.6A11.5 11.5 0 0 0 12 .5Z" />
    </svg>
  );
}
