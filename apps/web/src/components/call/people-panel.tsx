'use client';

import type { SyncBadge } from '../../realtime/stores';
import { Lock, LockOpen, MicOff, MoreHorizontal, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, type PublicUser } from '../../lib/api';
import { canModerate, canSetRoles, outranks, type Role } from '../../lib/call';
import { useSession } from '../../lib/session';
import { Avatar } from '../home/panel';
import type { RoomMember } from '../home/types';

const MEMBERS_POLL_MS = 5000;

const smallButton =
  'h-8 rounded-[8px] px-3 text-[13px] font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-60';

export function PeoplePanel({
  slug,
  myId,
  myRole,
  inCall,
  away,
  syncBadges,
  lobby,
  onLobbyChange,
  locked,
  onLockedChange,
  onClose,
}: {
  slug: string;
  myId: string;
  myRole: Role;
  inCall: ReadonlySet<string>;
  /** People whose tab is hidden (from realtime presence). */
  away: ReadonlySet<string>;
  /** Watch-together sync status per member (absent = in sync). */
  syncBadges: Readonly<Record<string, SyncBadge>>;
  lobby: PublicUser[];
  onLobbyChange: () => void;
  locked: boolean;
  onLockedChange: (locked: boolean) => void;
  onClose: () => void;
}) {
  const t = useTranslations('call');
  const { request } = useSession();
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const moderator = canModerate(myRole);

  const load = useCallback(() => {
    request<RoomMember[]>(`/v1/rooms/${slug}/members`).then(setMembers, () => undefined);
  }, [request, slug]);

  useEffect(() => {
    load();
    const id = setInterval(load, MEMBERS_POLL_MS);
    return () => {
      clearInterval(id);
    };
  }, [load]);

  /** Runs a moderation call, then refreshes; failures are shown, not thrown. */
  const act = useCallback(
    (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown, done?: string) => {
      setBusy(true);
      setNotice(null);
      request(path, { method, ...(body === undefined ? {} : { body }) })
        .then(() => {
          if (done !== undefined) setNotice(done);
          load();
          onLobbyChange();
        })
        .catch((error: unknown) => {
          setNotice(
            t('actionFailed', {
              reason: error instanceof ApiError ? error.message : String(error),
            }),
          );
        })
        .finally(() => {
          setBusy(false);
        });
    },
    [request, load, onLobbyChange, t],
  );

  const sorted = members.toSorted((a, b) => Number(inCall.has(b.id)) - Number(inCall.has(a.id)));

  return (
    <aside
      aria-label={t('people')}
      className="wa-tile flex h-full min-h-0 w-full flex-col bg-[#150a0c]/90"
    >
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="text-[17px] font-medium">{t('people')}</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('close')}
          className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-accent"
        >
          <X aria-hidden className="size-4" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {moderator ? (
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                act(`/v1/rooms/${slug}/mute-all`, 'POST', undefined, t('mutedAll'));
              }}
              className={`${smallButton} inline-flex items-center justify-center gap-1.5 bg-white/[0.07] hover:bg-white/[0.12]`}
            >
              <MicOff aria-hidden className="size-3.5" />
              {t('muteAll')}
            </button>
            <button
              type="button"
              disabled={busy}
              aria-pressed={locked}
              onClick={() => {
                request(`/v1/rooms/${slug}`, { method: 'PATCH', body: { locked: !locked } }).then(
                  () => {
                    onLockedChange(!locked);
                  },
                  (error: unknown) => {
                    setNotice(
                      t('actionFailed', {
                        reason: error instanceof ApiError ? error.message : String(error),
                      }),
                    );
                  },
                );
              }}
              className={`${smallButton} inline-flex items-center justify-center gap-1.5 ${locked ? 'bg-accent-solid text-white hover:bg-accent-solid-hover' : 'bg-white/[0.07] hover:bg-white/[0.12]'}`}
            >
              {locked ? (
                <Lock aria-hidden className="size-3.5" />
              ) : (
                <LockOpen aria-hidden className="size-3.5" />
              )}
              {locked ? t('unlock') : t('lock')}
            </button>
          </div>
        ) : null}
        {locked ? <p className="mt-2 text-[12px] text-fg-3">{t('lockedNote')}</p> : null}
        <p role="status" className="mt-3 text-[13px] text-fg-2 empty:hidden">
          {notice}
        </p>

        {moderator && lobby.length > 0 ? (
          <section className="mt-5">
            <h3 className="mb-2 flex items-center gap-2 text-[13px] font-medium text-fg-3">
              <span className="wa-live-dot size-2 rounded-full bg-accent" />
              {t('lobby')}
            </h3>
            <ul className="grid gap-1.5">
              {lobby.map((user) => (
                <li
                  key={user.id}
                  className="flex items-center gap-2.5 rounded-[10px] bg-accent/10 p-2"
                >
                  <Avatar name={user.displayName} url={user.avatarUrl} />
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">
                    {user.displayName}
                  </span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      act(`/v1/rooms/${slug}/requests/${user.id}/admit`, 'POST');
                    }}
                    className={`${smallButton} bg-accent-solid text-white hover:bg-accent-solid-hover`}
                  >
                    {t('admit')}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => {
                      act(`/v1/rooms/${slug}/requests/${user.id}/deny`, 'POST');
                    }}
                    className={`${smallButton} text-fg-2 hover:bg-white/10 hover:text-fg-1`}
                  >
                    {t('deny')}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        <ul className="mt-5 grid gap-1">
          {sorted.map((member) => (
            <MemberRow
              key={member.id}
              member={member}
              me={member.id === myId}
              myRole={myRole}
              inCall={inCall.has(member.id)}
              away={away.has(member.id)}
              badge={syncBadges[member.id]}
              busy={busy}
              act={act}
              slug={slug}
            />
          ))}
        </ul>
      </div>
    </aside>
  );
}

const BADGE_STYLE: Record<Exclude<SyncBadge, 'synced'>, string> = {
  drifting: 'bg-amber-400/15 text-amber-300',
  buffering: 'bg-sky-400/15 text-sky-300',
  catching_up: 'bg-white/10 text-fg-2',
};

function MemberRow({
  member,
  me,
  myRole,
  inCall,
  away,
  badge,
  busy,
  act,
  slug,
}: {
  badge: SyncBadge | undefined;
  member: RoomMember;
  me: boolean;
  myRole: Role;
  inCall: boolean;
  away: boolean;
  busy: boolean;
  act: (path: string, method: 'POST' | 'PATCH' | 'DELETE', body?: unknown) => void;
  slug: string;
}) {
  const t = useTranslations('call');
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState<'kick' | 'ban' | null>(null);
  const canAct = !me && canModerate(myRole) && outranks(myRole, member.role);

  // A destructive click needs a second click within a few seconds.
  useEffect(() => {
    if (confirm === null) return;
    const id = setTimeout(() => {
      setConfirm(null);
    }, 4000);
    return () => {
      clearTimeout(id);
    };
  }, [confirm]);

  const base = `/v1/rooms/${slug}/members/${member.id}`;
  const item =
    'w-full rounded-[8px] px-3 py-2 text-left text-[13px] transition-colors hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-60';

  return (
    <li className="rounded-[10px] hover:bg-white/[0.03]">
      <div className="flex items-center gap-2.5 p-2">
        <span className={inCall ? '' : 'opacity-50'}>
          <Avatar name={member.displayName} url={member.avatarUrl} />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">
            {member.displayName}
            {me ? <span className="font-normal text-fg-3"> ({t('you')})</span> : null}
          </p>
          <p className="text-[12px] text-fg-3">
            {t(`role_${member.role}`)} · {inCall ? t('inCall') : t('notInCall')}
            {inCall && away ? ` · ${t('away')}` : ''}
          </p>
          {inCall && badge !== undefined && badge !== 'synced' ? (
            <p
              className={`mt-0.5 inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ${BADGE_STYLE[badge]}`}
            >
              <span aria-hidden className="size-1.5 rounded-full bg-current" />
              {t(`sync_${badge}`, { name: member.displayName })}
            </p>
          ) : null}
        </div>
        {canAct ? (
          <button
            type="button"
            aria-expanded={open}
            aria-label={t('actionsFor', { name: member.displayName })}
            onClick={() => {
              setOpen((v) => !v);
              setConfirm(null);
            }}
            className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-accent"
          >
            <MoreHorizontal aria-hidden className="size-4" />
          </button>
        ) : null}
      </div>
      {open && canAct ? (
        <div className="mx-2 mb-2 grid gap-0.5 rounded-[10px] border border-white/[0.07] bg-black/30 p-1">
          {inCall ? (
            <button
              type="button"
              disabled={busy}
              className={item}
              onClick={() => {
                act(`${base}/mute`, 'POST');
              }}
            >
              {t('mute')}
            </button>
          ) : null}
          {canSetRoles(myRole) && (member.role === 'member' || member.role === 'cohost') ? (
            <button
              type="button"
              disabled={busy}
              className={item}
              onClick={() => {
                act(base, 'PATCH', { role: member.role === 'member' ? 'cohost' : 'member' });
              }}
            >
              {member.role === 'member' ? t('makeCohost') : t('makeMember')}
            </button>
          ) : null}
          <button
            type="button"
            disabled={busy}
            className={`${item} ${confirm === 'kick' ? 'bg-accent-solid text-white hover:bg-accent-solid-hover' : 'text-accent'}`}
            onClick={() => {
              if (confirm === 'kick') act(`${base}/kick`, 'POST');
              else setConfirm('kick');
            }}
          >
            {confirm === 'kick' ? t('confirmKick') : t('kick')}
          </button>
          <button
            type="button"
            disabled={busy}
            className={`${item} ${confirm === 'ban' ? 'bg-accent-solid text-white hover:bg-accent-solid-hover' : 'text-accent'}`}
            onClick={() => {
              if (confirm === 'ban') act(`${base}/ban`, 'POST');
              else setConfirm('ban');
            }}
          >
            {confirm === 'ban' ? t('confirmBan') : t('ban')}
          </button>
        </div>
      ) : null}
    </li>
  );
}
