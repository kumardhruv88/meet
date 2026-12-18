'use client';

import { Check, Link2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

/** Copies the room's invite link; on phones it opens the share sheet instead. */
export function InviteButton({ slug }: { slug: string }) {
  const t = useTranslations('prejoin');
  const [copied, setCopied] = useState(false);

  const invite = async () => {
    const url = `${window.location.origin}/r/${slug}`;
    const touch = window.matchMedia('(pointer: coarse)').matches;
    if (touch && typeof navigator.share === 'function') {
      await navigator.share({ url }).catch(() => undefined);
      return;
    }
    await navigator.clipboard.writeText(url);
    setCopied(true);
    window.setTimeout(() => {
      setCopied(false);
    }, 2000);
  };

  return (
    <button
      type="button"
      onClick={() => {
        void invite();
      }}
      className="inline-flex h-7 items-center gap-1.5 rounded-full bg-white/[0.08] px-2.5 text-[12px] font-medium text-fg-1 hover:bg-white/[0.14] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      {copied ? (
        <Check aria-hidden className="size-3.5 text-emerald-300" />
      ) : (
        <Link2 aria-hidden className="size-3.5" />
      )}
      <span aria-live="polite">{copied ? t('copied') : t('copyInvite')}</span>
    </button>
  );
}
