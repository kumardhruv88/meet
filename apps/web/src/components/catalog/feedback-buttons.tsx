'use client';

import { EyeOff, ThumbsDown, ThumbsUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';

type Signal = 'up' | 'down' | 'not_interested';

/** Thumbs up / down / not interested: tunes "For you" (docs/19 D-8). */
export function FeedbackButtons({ titleKey }: { titleKey: string }) {
  const t = useTranslations('catalog');
  const { request } = useSession();
  const state = useResource<{ signals: string[] }>(`/v1/feedback?title=${titleKey}`);
  const on = new Set(state.data?.signals ?? []);

  const toggle = (signal: Signal) => {
    request('/v1/feedback', {
      method: 'PUT',
      body: { titleKey, signal, on: !on.has(signal) },
    }).then(state.reload, () => undefined);
  };

  const button = (signal: Signal, label: string, icon: React.ReactNode, activeClass: string) => (
    <button
      type="button"
      aria-pressed={on.has(signal)}
      aria-label={label}
      title={label}
      disabled={state.status !== 'ready'}
      onClick={() => {
        toggle(signal);
      }}
      className={`grid size-12 place-items-center rounded-[12px] border backdrop-blur transition-all hover:scale-105 disabled:opacity-50 ${
        on.has(signal)
          ? activeClass
          : 'border-white/15 bg-white/[0.06] text-fg-2 hover:bg-white/[0.12] hover:text-fg-1'
      }`}
    >
      {icon}
    </button>
  );

  return (
    <div role="group" aria-label={t('feedback')} className="flex gap-2">
      {button(
        'up',
        t('like'),
        <ThumbsUp aria-hidden className="size-4" />,
        'border-accent/60 bg-accent-solid/90 text-white',
      )}
      {button(
        'down',
        t('dislike'),
        <ThumbsDown aria-hidden className="size-4" />,
        'border-white/40 bg-white/20 text-white',
      )}
      {button(
        'not_interested',
        t('notInterested'),
        <EyeOff aria-hidden className="size-4" />,
        'border-white/40 bg-white/20 text-white',
      )}
    </div>
  );
}

/** Fire-and-forget implicit signal (trailer views, clicks). */
export function useSignal() {
  const { request } = useSession();
  return (titleKey: string, signal: 'trailer_view' | 'click') => {
    void request('/v1/feedback', { method: 'PUT', body: { titleKey, signal } }).catch(
      () => undefined,
    );
  };
}
