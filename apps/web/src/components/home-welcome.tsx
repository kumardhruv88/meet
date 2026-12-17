'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useRouter } from '../i18n/navigation';
import { useSession } from '../lib/session';

export function HomeWelcome() {
  const t = useTranslations('auth');
  const { state, signOut } = useSession();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  if (state.status !== 'signedIn') return null;

  return (
    <section>
      <h1 className="text-[clamp(2rem,4vw,3rem)] font-semibold leading-tight tracking-[-0.03em] break-words">
        {t('welcome', { name: state.user.displayName })}
      </h1>
      <p className="mt-3 max-w-[56ch] leading-relaxed text-fg-2">{t('homeBody')}</p>
      {state.user.isGuest ? <p className="mt-2 text-sm text-fg-3">{t('guestNote')}</p> : null}
      <button
        type="button"
        disabled={leaving}
        onClick={() => {
          setLeaving(true);
          void signOut().then(() => {
            router.replace('/');
          });
        }}
        className="mt-8 h-11 rounded-[10px] border border-white/10 px-5 text-[15px] font-medium transition-colors hover:bg-white/[0.08] disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {leaving ? t('signingOut') : t('signOut')}
      </button>
    </section>
  );
}
