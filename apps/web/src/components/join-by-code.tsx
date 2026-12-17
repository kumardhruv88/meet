'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type SubmitEvent } from 'react';
import { extractRoomSlug } from '../lib/room-code';
import { useRouter } from '../i18n/navigation';

export function JoinByCode() {
  const t = useTranslations('hero');
  const router = useRouter();
  const id = useId();
  const [error, setError] = useState(false);

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get('code');
    const slug = typeof value === 'string' ? extractRoomSlug(value) : null;
    setError(slug === null);
    if (slug !== null) router.push(`/r/${slug}`);
  }

  return (
    <form onSubmit={onSubmit} noValidate className="w-full max-w-sm">
      <label htmlFor={id} className="sr-only">
        {t('codeLabel')}
      </label>
      <div className="flex h-11 items-center rounded-[10px] border border-white/10 bg-white/[0.05] pl-3.5 pr-1 focus-within:border-accent/70 focus-within:ring-2 focus-within:ring-accent/30">
        <input
          id={id}
          name="code"
          autoComplete="off"
          spellCheck={false}
          autoCapitalize="none"
          enterKeyHint="go"
          placeholder={t('codePlaceholder')}
          aria-invalid={error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={() => {
            if (error) setError(false);
          }}
          className="min-w-0 flex-1 bg-transparent text-[15px] text-fg-1 tabular-nums placeholder:text-fg-3 focus:outline-none"
        />
        <button
          type="submit"
          className="h-9 rounded-[8px] px-4 text-sm font-medium text-fg-1 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {t('join')}
        </button>
      </div>
      <p id={`${id}-error`} role="alert" className="mt-2 min-h-5 text-[13px] text-accent">
        {error ? t('codeInvalid') : null}
      </p>
    </form>
  );
}
