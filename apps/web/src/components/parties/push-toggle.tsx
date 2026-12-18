'use client';

import { Bell, BellOff, BellRing, Loader2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { usePush } from './use-push';

/** "Remind me on this device": Web Push for party reminders. */
export function PushToggle() {
  const t = useTranslations('parties');
  const { state, enable, disable } = usePush();
  if (state === 'unsupported' || state === 'off') return null;
  if (state === 'denied')
    return (
      <p className="flex items-center gap-2 text-[12px] text-fg-3">
        <BellOff aria-hidden className="size-3.5" />
        {t('pushDenied')}
      </p>
    );
  const on = state === 'subscribed';
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={state === 'loading'}
      onClick={() => {
        void (on ? disable() : enable());
      }}
      className={`flex h-11 items-center gap-2 rounded-[12px] border px-4 text-sm font-medium transition-colors disabled:opacity-60 ${
        on
          ? 'border-accent/50 bg-accent/10 text-fg-1 hover:bg-accent/20'
          : 'border-white/15 bg-white/[0.05] text-fg-2 hover:bg-white/[0.1] hover:text-fg-1'
      }`}
    >
      {state === 'loading' ? (
        <Loader2 aria-hidden className="size-4 animate-spin" />
      ) : on ? (
        <BellRing aria-hidden className="size-4 text-accent" />
      ) : (
        <Bell aria-hidden className="size-4" />
      )}
      {on ? t('pushOn') : t('pushOff')}
    </button>
  );
}
