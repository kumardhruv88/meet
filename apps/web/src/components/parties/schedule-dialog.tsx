'use client';

import { CalendarPlus, Loader2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../../lib/api';
import { defaultStart, toLocalInput, type Party } from '../../lib/parties';
import { useResource } from '../../lib/use-resource';
import { useSession } from '../../lib/session';
import type { RoomSummary } from '../home/types';

const DURATIONS = [90, 120, 150, 180, 240];

/**
 * Plans a watch party. Inside a call the room is fixed; elsewhere (title page,
 * parties page) the user picks one of their rooms.
 */
export function ScheduleDialog({
  roomSlug,
  titleKey,
  defaultName = '',
  onClose,
  onScheduled,
}: {
  roomSlug?: string;
  titleKey?: string;
  defaultName?: string;
  onClose: () => void;
  onScheduled?: (party: Party) => void;
}) {
  const t = useTranslations('parties');
  const { request } = useSession();
  const rooms = useResource<RoomSummary[]>('/v1/rooms');
  const [now] = useState(() => Date.now());
  const [name, setName] = useState(defaultName);
  const [when, setWhen] = useState(() => toLocalInput(defaultStart(now)));
  const [duration, setDuration] = useState(120);
  const [note, setNote] = useState('');
  const [slug, setSlug] = useState(roomSlug ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<Party | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal();
  }, []);

  const choices =
    roomSlug === undefined ? (rooms.data ?? []).filter((r) => r.myRole !== 'guest') : [];
  const room = slug !== '' ? slug : (choices[0]?.slug ?? '');

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="schedule-title"
      className="m-auto w-[min(94vw,460px)] rounded-[20px] border border-white/10 bg-surface-solid p-0 text-fg-1 shadow-[0_40px_120px_rgb(0_0_0/0.6)] backdrop:bg-black/70 backdrop:backdrop-blur-sm"
    >
      <div className="relative overflow-hidden px-6 pb-6 pt-6">
        <div className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-accent/20 blur-3xl" />
        <div className="relative flex items-start justify-between gap-4">
          <div>
            <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.12em] text-accent">
              <CalendarPlus aria-hidden className="size-3.5" />
              {t('eyebrow')}
            </p>
            <h2 id="schedule-title" className="mt-1 text-xl font-semibold tracking-tight">
              {done === null ? t('scheduleTitle') : t('scheduled')}
            </h2>
          </div>
          <button
            type="button"
            aria-label={t('close')}
            onClick={() => dialog.current?.close()}
            className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>

        {done !== null ? (
          <div className="relative mt-4">
            <p className="text-sm text-fg-2">
              {t('scheduledBody', {
                name: done.name,
                when: new Date(done.startsAt).toLocaleString(undefined, {
                  weekday: 'long',
                  hour: 'numeric',
                  minute: '2-digit',
                  month: 'short',
                  day: 'numeric',
                }),
              })}
            </p>
            <button
              type="button"
              onClick={() => dialog.current?.close()}
              className="mt-5 h-11 w-full rounded-[12px] bg-accent-solid text-sm font-semibold text-white hover:bg-accent-solid-hover"
            >
              {t('done')}
            </button>
          </div>
        ) : (
          <form
            className="relative mt-5 grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              const startsAt = new Date(when);
              if (room === '' || name.trim() === '' || Number.isNaN(startsAt.getTime())) return;
              setBusy(true);
              setError(null);
              request<Party>('/v1/parties', {
                method: 'POST',
                body: {
                  roomSlug: room,
                  name: name.trim(),
                  startsAt: startsAt.toISOString(),
                  durationMin: duration,
                  ...(note.trim() === '' ? {} : { note: note.trim() }),
                  ...(titleKey === undefined ? {} : { titleKey }),
                },
              }).then(
                (party) => {
                  setBusy(false);
                  setDone(party);
                  onScheduled?.(party);
                },
                (err: unknown) => {
                  setBusy(false);
                  setError(err instanceof ApiError ? err.message : t('failed'));
                },
              );
            }}
          >
            <Field label={t('name')}>
              <input
                required
                autoFocus
                value={name}
                maxLength={80}
                onChange={(e) => {
                  setName(e.target.value);
                }}
                placeholder={t('namePlaceholder')}
                className={inputClass}
              />
            </Field>
            {roomSlug === undefined ? (
              <Field label={t('room')}>
                {rooms.status === 'ready' && choices.length === 0 ? (
                  <p className="text-sm text-fg-3">{t('noRooms')}</p>
                ) : (
                  <select
                    value={room}
                    onChange={(e) => {
                      setSlug(e.target.value);
                    }}
                    className={inputClass}
                  >
                    {choices.map((r) => (
                      <option key={r.slug} value={r.slug} className="bg-surface-solid">
                        {r.name}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : null}
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <Field label={t('when')}>
                <input
                  type="datetime-local"
                  required
                  value={when}
                  min={toLocalInput(now)}
                  onChange={(e) => {
                    setWhen(e.target.value);
                  }}
                  className={`${inputClass} [color-scheme:dark]`}
                />
              </Field>
              <Field label={t('length')}>
                <select
                  value={duration}
                  onChange={(e) => {
                    setDuration(Number(e.target.value));
                  }}
                  className={inputClass}
                >
                  {DURATIONS.map((d) => (
                    <option key={d} value={d} className="bg-surface-solid">
                      {t('hours', { h: d / 60 })}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field label={t('note')}>
              <textarea
                value={note}
                maxLength={500}
                rows={2}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
                placeholder={t('notePlaceholder')}
                className={`${inputClass} h-auto resize-none py-2`}
              />
            </Field>
            {error === null ? null : (
              <p role="alert" className="text-[13px] text-accent">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || room === ''}
              className="flex h-12 items-center justify-center gap-2 rounded-[12px] bg-accent-solid text-sm font-semibold text-white shadow-[0_12px_32px_rgb(224_40_63/0.35)] transition-colors hover:bg-accent-solid-hover disabled:opacity-60"
            >
              {busy ? <Loader2 aria-hidden className="size-4 animate-spin" /> : null}
              {t('schedule')}
            </button>
            <p className="text-center text-[12px] text-fg-3">{t('reminderHint')}</p>
          </form>
        )}
      </div>
    </dialog>
  );
}

const inputClass =
  'h-11 w-full rounded-[10px] border border-white/12 bg-black/30 px-3 text-sm outline-none transition-colors placeholder:text-fg-3 focus:border-accent';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="grid gap-1.5">
      <span className="text-[12px] font-medium text-fg-2">{label}</span>
      {children}
    </label>
  );
}
