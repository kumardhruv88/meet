'use client';

import { Plus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useId, useState, type SubmitEvent } from 'react';
import { ApiError, formText } from '../../lib/api';
import { useSession } from '../../lib/session';
import { useResource } from '../../lib/use-resource';
import { fieldClass } from '../auth-shell';
import { Avatar, Panel, RetryRow } from './panel';
import type { FriendLists } from './types';

type Outcome = 'requested' | 'accepted' | 'already-friends' | 'already-requested';
const OUTCOME_MESSAGE = {
  requested: 'requested',
  accepted: 'accepted',
  'already-friends': 'alreadyFriends',
  'already-requested': 'alreadyRequested',
} as const;

export function FriendsPanel() {
  const t = useTranslations('home');
  const { request } = useSession();
  const lists = useResource<FriendLists>('/v1/friends');
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  function act(path: string, method: 'POST' | 'DELETE') {
    request(path, { method }).then(lists.reload, lists.reload);
  }

  function onAdd(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const username = formText(form, 'username').replace(/^@/, '').toLowerCase();
    setPending(true);
    setNotice(null);
    request<{ status: Outcome }>('/v1/friends/requests', { method: 'POST', body: { username } })
      .then(({ status }) => {
        form.reset();
        setNotice({ ok: true, text: t(OUTCOME_MESSAGE[status], { username }) });
        lists.reload();
      })
      .catch((err: unknown) => {
        setNotice({ ok: false, text: err instanceof ApiError ? err.message : String(err) });
      })
      .finally(() => {
        setPending(false);
      });
  }

  return (
    <Panel
      title={t('friendsTitle')}
      titleId={`${id}-title`}
      action={
        <button
          type="button"
          aria-expanded={adding}
          aria-controls={`${id}-add`}
          aria-label={t('addFriend')}
          onClick={() => {
            setAdding((v) => !v);
            setNotice(null);
          }}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          {adding ? <X aria-hidden className="size-4" /> : <Plus aria-hidden className="size-4" />}
        </button>
      }
    >
      {adding ? (
        <form id={`${id}-add`} onSubmit={onAdd} className="mb-4 grid gap-2">
          <label htmlFor={`${id}-username`} className="sr-only">
            {t('usernameLabel')}
          </label>
          <div className="flex gap-2">
            <input
              id={`${id}-username`}
              name="username"
              required
              maxLength={31}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder={t('usernamePlaceholder')}
              className={fieldClass}
            />
            <button
              type="submit"
              disabled={pending}
              className="h-11 shrink-0 rounded-[10px] bg-accent-solid px-4 text-sm font-medium text-white transition-colors hover:bg-accent-solid-hover disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {pending ? t('sending') : t('send')}
            </button>
          </div>
        </form>
      ) : null}
      <p
        role="status"
        className={`mb-3 text-[13px] empty:hidden ${notice?.ok === false ? 'text-accent' : 'text-fg-2'}`}
      >
        {notice?.text}
      </p>

      {lists.status === 'loading' ? (
        <div
          aria-hidden
          className="h-24 animate-pulse rounded-[12px] bg-white/[0.04] motion-reduce:animate-none"
        />
      ) : lists.status === 'error' ? (
        <RetryRow message={t('friendsError')} retry={t('retry')} onRetry={lists.reload} />
      ) : (
        <div className="grid gap-5">
          {lists.data.incoming.length > 0 ? (
            <div>
              <h3 className="mb-2 text-[13px] font-medium text-fg-3">{t('incoming')}</h3>
              <ul className="grid gap-1">
                {lists.data.incoming.map((user) => (
                  <li
                    key={user.id}
                    className="flex items-center gap-3 rounded-[10px] bg-accent/10 p-2"
                  >
                    <Avatar name={user.displayName} url={user.avatarUrl} />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">
                      {user.displayName}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        act(`/v1/friends/requests/${user.id}/accept`, 'POST');
                      }}
                      className="h-8 rounded-[8px] bg-accent-solid px-3 text-[13px] font-medium text-white hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                    >
                      {t('accept')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        act(`/v1/friends/${user.id}`, 'DELETE');
                      }}
                      className="h-8 rounded-[8px] px-3 text-[13px] text-fg-2 hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                    >
                      {t('decline')}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {lists.data.friends.length === 0 && lists.data.outgoing.length === 0 ? (
            <p className="text-sm leading-relaxed text-fg-2">{t('friendsEmpty')}</p>
          ) : (
            <ul className="grid gap-1">
              {lists.data.friends.map((user) => (
                <li
                  key={user.id}
                  className="flex items-center gap-3 rounded-[10px] p-2 hover:bg-white/[0.04]"
                >
                  <Avatar name={user.displayName} url={user.avatarUrl} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{user.displayName}</p>
                    <p className="truncate text-[13px] text-fg-3" translate="no">
                      @{user.username}
                    </p>
                  </div>
                </li>
              ))}
              {lists.data.outgoing.map((user) => (
                <li key={user.id} className="flex items-center gap-3 rounded-[10px] p-2 opacity-70">
                  <Avatar name={user.displayName} url={user.avatarUrl} />
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{user.displayName}</p>
                    <p className="truncate text-[13px] text-fg-3">{t('pending')}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </Panel>
  );
}
