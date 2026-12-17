'use client';

import { useTranslations } from 'next-intl';
import { useId, useState, type SubmitEvent } from 'react';
import { ApiError, formText } from '../../lib/api';
import { useSession } from '../../lib/session';
import { fieldClass, primaryButtonClass } from '../auth-shell';
import type { RoomSummary } from './types';

const ACCESS = [
  { value: 'link', label: 'accessLink' },
  { value: 'knock', label: 'accessKnock' },
  { value: 'invite', label: 'accessInvite' },
] as const;

export function CreateRoom({ onCreated }: { onCreated: (room: RoomSummary) => void }) {
  const t = useTranslations('home');
  const { request } = useSession();
  const id = useId();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function onSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = formText(form, 'name');
    const access = formText(form, 'access');
    setPending(true);
    setError(null);
    request<RoomSummary>('/v1/rooms', {
      method: 'POST',
      body: { name, access },
      // A double click or a retried request must not create two rooms.
      headers: { 'idempotency-key': crypto.randomUUID() },
    })
      .then((room) => {
        form.reset();
        onCreated(room);
      })
      .catch((err: unknown) => {
        setError(err instanceof ApiError ? err.message : String(err));
      })
      .finally(() => {
        setPending(false);
      });
  }

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <div className="grid gap-2">
        <label htmlFor={`${id}-name`} className="text-sm font-medium">
          {t('nameLabel')}
        </label>
        <input
          id={`${id}-name`}
          name="name"
          required
          maxLength={80}
          autoComplete="off"
          placeholder={t('namePlaceholder')}
          aria-invalid={error !== null}
          aria-describedby={`${id}-error`}
          className={fieldClass}
        />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">{t('accessLabel')}</legend>
        <div className="flex flex-wrap gap-2">
          {ACCESS.map((option, index) => (
            <label key={option.value} className="cursor-pointer">
              <input
                type="radio"
                name="access"
                value={option.value}
                defaultChecked={index === 0}
                className="peer sr-only"
              />
              <span className="inline-flex h-9 items-center rounded-full border border-white/10 px-4 text-sm text-fg-2 transition-colors hover:border-white/25 peer-checked:border-transparent peer-checked:bg-accent-solid peer-checked:text-white peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-white">
                {t(option.label)}
              </span>
            </label>
          ))}
        </div>
      </fieldset>
      <p id={`${id}-error`} role="alert" className="text-[13px] text-accent empty:hidden">
        {error}
      </p>
      <button
        type="submit"
        disabled={pending}
        className={`${primaryButtonClass} sm:w-auto sm:justify-self-start`}
      >
        {pending ? t('creating') : t('create')}
      </button>
    </form>
  );
}
