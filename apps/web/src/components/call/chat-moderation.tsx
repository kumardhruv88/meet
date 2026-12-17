'use client';

import { REPORT_REASONS, type ReportReason } from '@watchalong/protocol';
import { Ban, Check, Flag, MicOff, MoreHorizontal, Trash2 } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { useSession } from '../../lib/session';

export interface ChatRules {
  slowModeSeconds: number;
  profanityFilter: boolean;
}

const SLOW_MODE_STEPS = [0, 5, 10, 30, 60];
const MUTE_MINUTES = [5, 15, 60];

const menuItem =
  'flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left text-[13px] hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent';

/** Ids of people the user blocked; their chat messages are hidden. */
export function useBlocked() {
  const { request } = useSession();
  const [blocked, setBlocked] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => {
    const controller = new AbortController();
    request<{ blocked: { id: string }[] }>('/v1/friends', { signal: controller.signal }).then(
      (lists) => {
        setBlocked(new Set(lists.blocked.map((u) => u.id)));
      },
      () => undefined,
    );
    return () => {
      controller.abort();
    };
  }, [request]);
  const block = useCallback(
    async (userId: string) => {
      await request(`/v1/blocks/${userId}`, { method: 'POST' });
      setBlocked((set) => new Set([...set, userId]));
    },
    [request],
  );
  return { blocked, block };
}

/**
 * Overflow menu of a message: report and block for everyone, chat mute for
 * moderators. Each action reports its outcome through `onDone`.
 */
export function MessageMenu({
  slug,
  messageId,
  authorId,
  authorName,
  mine,
  moderator,
  muted,
  onBlock,
  onDone,
}: {
  slug: string;
  messageId: string;
  authorId: string | null;
  authorName: string;
  mine: boolean;
  moderator: boolean;
  muted: boolean;
  onBlock: (userId: string) => Promise<void>;
  onDone: (notice: string) => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const [open, setOpen] = useState<'menu' | 'report' | null>(null);
  const failed = (error: unknown) => {
    onDone(error instanceof ApiError ? error.message : t('chat_actionFailed'));
  };
  const run = (action: () => Promise<unknown>, done: string) => {
    setOpen(null);
    action().then(() => {
      onDone(done);
    }, failed);
  };

  if (mine || authorId === null) return null;
  return (
    <div className="relative">
      <button
        type="button"
        aria-label={t('chat_more')}
        aria-expanded={open !== null}
        onClick={() => {
          setOpen((v) => (v === null ? 'menu' : null));
        }}
        className="grid size-7 place-items-center rounded-[6px] text-fg-2 hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent"
      >
        <MoreHorizontal aria-hidden className="size-3.5" />
      </button>
      {open === null ? null : (
        <div
          role="menu"
          className="absolute right-0 top-8 z-20 w-52 rounded-[10px] border border-white/10 bg-[#1d0f12] p-1 shadow-xl"
          onKeyDown={(e) => {
            if (e.key === 'Escape') setOpen(null);
          }}
        >
          {open === 'report' ? (
            <>
              <p className="px-2 py-1 text-[11px] text-fg-3">{t('chat_reportWhy')}</p>
              {REPORT_REASONS.map((reason: ReportReason) => (
                <button
                  key={reason}
                  type="button"
                  role="menuitem"
                  className={menuItem}
                  onClick={() => {
                    run(
                      () =>
                        request(`/v1/rooms/${slug}/messages/${messageId}/report`, {
                          method: 'POST',
                          body: { reason },
                        }),
                      t('chat_reported'),
                    );
                  }}
                >
                  {t(`chat_reason_${reason}`)}
                </button>
              ))}
            </>
          ) : (
            <>
              <button
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  setOpen('report');
                }}
              >
                <Flag aria-hidden className="size-3.5" />
                {t('chat_report')}
              </button>
              <button
                type="button"
                role="menuitem"
                className={menuItem}
                onClick={() => {
                  run(() => onBlock(authorId), t('chat_blocked', { name: authorName }));
                }}
              >
                <Ban aria-hidden className="size-3.5" />
                {t('chat_block', { name: authorName })}
              </button>
              {moderator ? (
                muted ? (
                  <button
                    type="button"
                    role="menuitem"
                    className={menuItem}
                    onClick={() => {
                      run(
                        () =>
                          request(`/v1/rooms/${slug}/members/${authorId}/chat-mute`, {
                            method: 'PUT',
                            body: { minutes: null },
                          }),
                        t('chat_unmuted', { name: authorName }),
                      );
                    }}
                  >
                    <MicOff aria-hidden className="size-3.5" />
                    {t('chat_unmute')}
                  </button>
                ) : (
                  MUTE_MINUTES.map((minutes) => (
                    <button
                      key={minutes}
                      type="button"
                      role="menuitem"
                      className={menuItem}
                      onClick={() => {
                        run(
                          () =>
                            request(`/v1/rooms/${slug}/members/${authorId}/chat-mute`, {
                              method: 'PUT',
                              body: { minutes },
                            }),
                          t('chat_mutedFor', { name: authorName, minutes }),
                        );
                      }}
                    >
                      <MicOff aria-hidden className="size-3.5" />
                      {t('chat_muteFor', { minutes })}
                    </button>
                  ))
                )
              ) : null}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Slow mode and profanity filter, for hosts and co-hosts. */
export function ChatRulesPanel({
  slug,
  rules,
  onNotice,
}: {
  slug: string;
  rules: ChatRules;
  onNotice: (notice: string) => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const save = (settings: Partial<ChatRules>) => {
    request(`/v1/rooms/${slug}`, { method: 'PATCH', body: { settings } }).catch(
      (error: unknown) => {
        onNotice(error instanceof ApiError ? error.message : t('chat_actionFailed'));
      },
    );
  };
  return (
    <div className="flex flex-col gap-3 border-b border-white/[0.07] px-4 pb-3 text-[13px]">
      <label className="flex items-center justify-between gap-3">
        {t('chat_slowMode')}
        <select
          value={rules.slowModeSeconds}
          onChange={(e) => {
            save({ slowModeSeconds: Number(e.target.value) });
          }}
          className="h-8 rounded-[8px] border border-white/10 bg-[#1d0f12] px-2"
        >
          {SLOW_MODE_STEPS.map((s) => (
            <option key={s} value={s}>
              {s === 0 ? t('chat_slowModeOff') : t('chat_slowModeSeconds', { seconds: s })}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-3">
        {t('chat_profanityFilter')}
        <input
          type="checkbox"
          checked={rules.profanityFilter}
          onChange={(e) => {
            save({ profanityFilter: e.target.checked });
          }}
          className="size-4 accent-[var(--color-accent,#e0465a)]"
        />
      </label>
    </div>
  );
}

interface OpenReport {
  messageId: string;
  authorName: string | null;
  text: string;
  deleted: boolean;
  reasons: ReportReason[];
  count: number;
}

/** Open reports, with "dismiss" and "delete message" for each. */
export function ReportsPanel({
  slug,
  onDelete,
}: {
  slug: string;
  onDelete: (messageId: string) => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const [reports, setReports] = useState<OpenReport[] | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    request<{ reports: OpenReport[] }>(`/v1/rooms/${slug}/reports`, {
      signal: controller.signal,
    }).then(
      (page) => {
        setReports(page.reports);
      },
      () => {
        setReports([]);
      },
    );
    return () => {
      controller.abort();
    };
  }, [request, slug]);

  const resolve = (messageId: string) => {
    setReports((list) => list?.filter((r) => r.messageId !== messageId) ?? null);
    request(`/v1/rooms/${slug}/reports/${messageId}`, { method: 'DELETE' }).catch(() => undefined);
  };

  return (
    <div className="max-h-64 overflow-y-auto border-b border-white/[0.07] px-4 pb-3">
      {reports === null ? (
        <p className="py-3 text-center text-[12px] text-fg-3">{t('chat_loading')}</p>
      ) : reports.length === 0 ? (
        <p className="py-3 text-center text-[12px] text-fg-3">{t('chat_reportsNone')}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {reports.map((r) => (
            <li key={r.messageId} className="rounded-[8px] bg-white/[0.04] p-2 text-[12px]">
              <p className="text-fg-2">
                <span className="font-medium text-fg-1">
                  {r.authorName ?? t('chat_deletedUser')}
                </span>{' '}
                · {t('chat_reportCount', { count: r.count })} ·{' '}
                {r.reasons.map((reason) => t(`chat_reason_${reason}`)).join(', ')}
              </p>
              <p className="mt-1 line-clamp-3 break-words text-fg-1">
                {r.deleted ? <em className="text-fg-3">{t('chat_deleted')}</em> : r.text}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    resolve(r.messageId);
                  }}
                  className="flex items-center gap-1 rounded-[6px] px-2 py-1 hover:bg-white/10"
                >
                  <Check aria-hidden className="size-3.5" />
                  {t('chat_reportDismiss')}
                </button>
                {r.deleted ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      onDelete(r.messageId);
                      resolve(r.messageId);
                    }}
                    className="flex items-center gap-1 rounded-[6px] px-2 py-1 text-accent hover:bg-white/10"
                  >
                    <Trash2 aria-hidden className="size-3.5" />
                    {t('chat_delete')}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
