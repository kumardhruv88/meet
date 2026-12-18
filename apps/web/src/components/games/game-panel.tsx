'use client';

import type {
  ClashMove,
  ClashView,
  GameKind,
  LudoMove,
  LudoView,
  RummyMove,
  RummyView,
  TeenPattiMove,
  TeenPattiView,
} from '@watchalong/games';
import { Bot, Gamepad2, Loader2, LogOut, ShieldCheck, Trophy, UserPlus, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api';
import { GAME_KINDS, nameOf, turnLeft, type GameSnapshot } from '../../lib/games';
import { useSession } from '../../lib/session';
import { useResource } from '../../lib/use-resource';
import { useRoomState } from '../../realtime/provider';
import { ClashTable, RummyTable, TeenPattiTable } from './card-tables';
import { LudoBoard } from './ludo-board';

function TurnTimer({ game }: { game: GameSnapshot }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (game.deadline === null) return;
    const id = setInterval(() => {
      setNow(Date.now());
    }, 250);
    return () => {
      clearInterval(id);
    };
  }, [game.deadline]);
  const left = turnLeft(game.deadline, game.turnMs, now);
  if (game.status !== 'playing') return null;
  return (
    <div className="h-1 w-full overflow-hidden rounded-full bg-white/10" aria-hidden>
      <div
        className={`h-full rounded-full transition-[width] duration-200 ${left < 0.25 ? 'bg-accent' : 'bg-emerald-400'}`}
        style={{ width: `${String(left * 100)}%` }}
      />
    </div>
  );
}

/**
 * The room's table game (docs/10): pick a game, gather seats (people or
 * bots), play with a private view, and see the result with the revealed
 * seed. Refetches whenever the server says the game moved.
 */
export function GamePanel({ slug, onClose }: { slug: string; onClose: () => void }) {
  const t = useTranslations('games');
  const { request, state } = useSession();
  const me = state.status === 'signedIn' ? state.user.id : null;
  const at = useRoomState((s) => s.gameAt);
  const res = useResource<{ game: GameSnapshot | null }>(`/v1/rooms/${slug}/game`, at);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<GameKind>('ludo');
  const [quick, setQuick] = useState(false);
  const base = `/v1/rooms/${slug}/game`;
  const game = res.data?.game ?? null;

  const call = (path: string, method: 'POST' | 'DELETE', body?: object) => {
    setBusy(true);
    setError(null);
    request(`${base}${path}`, { method, ...(body === undefined ? {} : { body }) }).then(
      () => {
        setBusy(false);
        res.reload();
      },
      (e: unknown) => {
        setBusy(false);
        setError(e instanceof ApiError ? e.message : t('failed'));
        res.reload();
      },
    );
  };
  const move = (m: LudoMove | ClashMove | TeenPattiMove | RummyMove) => {
    call('/moves', 'POST', { move: m });
  };

  const seated = game?.you !== null && game?.you !== undefined;
  const isHost = game?.hostId === me;
  const props = { seats: game?.seats ?? [], me: seated ? me : null, busy, onMove: move };

  return (
    <aside
      aria-label={t('title')}
      className="wa-tile flex h-full min-h-0 w-full flex-col bg-[#0c0f14]/95"
    >
      <div className="flex items-center justify-between px-4 pt-4">
        <h2 className="flex items-center gap-2 text-[17px] font-medium">
          <Gamepad2 aria-hidden className="size-4 text-accent" />
          {game === null ? t('title') : game.name}
        </h2>
        <div className="flex items-center gap-1">
          {game !== null && game.status !== 'over' && (isHost || seated) ? (
            <button
              type="button"
              onClick={() => {
                if (game.status === 'lobby') call('/leave', 'POST');
                else if (window.confirm(t('resignConfirm'))) move({ type: 'resign' });
              }}
              disabled={busy || !seated}
              aria-label={game.status === 'lobby' ? t('leaveTable') : t('resign')}
              title={game.status === 'lobby' ? t('leaveTable') : t('resign')}
              className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 hover:text-fg-1 disabled:opacity-40"
            >
              <LogOut aria-hidden className="size-4" />
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            aria-label={t('close')}
            className="grid size-8 place-items-center rounded-[8px] text-fg-2 hover:bg-white/10 hover:text-fg-1"
          >
            <X aria-hidden className="size-4" />
          </button>
        </div>
      </div>
      {game === null ? null : (
        <div className="px-4 pt-2">
          <TurnTimer game={game} />
        </div>
      )}
      {error === null ? null : (
        <p role="alert" className="mx-4 mt-2 text-[12px] text-accent">
          {error}
        </p>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4 pt-3">
        {res.status === 'loading' ? (
          <div className="grid place-items-center py-10">
            <Loader2 aria-label={t('loading')} className="size-5 animate-spin text-fg-3" />
          </div>
        ) : res.status === 'error' ? (
          <p role="alert" className="py-6 text-center text-[13px] text-fg-2">
            {t('failed')}
          </p>
        ) : game === null || (game.status === 'over' && game.view === null) ? (
          <div className="space-y-3">
            <p className="text-[13px] text-fg-3">{t('pickHint')}</p>
            <div className="grid grid-cols-2 gap-2">
              {GAME_KINDS.map((g) => (
                <button
                  key={g.kind}
                  type="button"
                  aria-pressed={kind === g.kind}
                  onClick={() => {
                    setKind(g.kind);
                  }}
                  className={`rounded-[12px] border p-3 text-left transition-colors ${kind === g.kind ? 'border-accent bg-accent/10' : 'border-white/10 bg-white/5 hover:bg-white/10'}`}
                >
                  <span className="text-[22px]" aria-hidden>
                    {g.emoji}
                  </span>
                  <span className="mt-1 block text-[14px] font-medium">{t(`kind_${g.kind}`)}</span>
                  <span className="block text-[11px] text-fg-3">
                    {t('players', { range: g.players })}
                  </span>
                </button>
              ))}
            </div>
            <p className="text-[12px] text-fg-3">{t(`about_${kind}`)}</p>
            {kind === 'ludo' ? (
              <label className="flex items-center gap-2 text-[13px]">
                <input
                  type="checkbox"
                  checked={quick}
                  onChange={(e) => {
                    setQuick(e.target.checked);
                  }}
                />
                {t('quickLudo')}
              </label>
            ) : null}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                call(
                  '',
                  'POST',
                  kind === 'ludo' ? { kind, options: { tokens: quick ? 2 : 4 } } : { kind },
                );
              }}
              className="h-10 w-full rounded-full bg-accent-solid text-[14px] font-medium text-white hover:bg-accent-solid-hover disabled:opacity-50"
            >
              {t('openTable')}
            </button>
          </div>
        ) : game.status === 'lobby' ? (
          <div className="space-y-3">
            <p className="text-[13px] text-fg-3">
              {t('lobbyHint', { min: game.minPlayers, max: game.maxPlayers })}
            </p>
            <ul className="space-y-1.5">
              {game.seats.map((s) => (
                <li
                  key={s.id}
                  className="flex items-center justify-between rounded-[10px] bg-white/5 px-3 py-2 text-[13px]"
                >
                  <span className="flex items-center gap-2">
                    {s.bot ? <Bot aria-hidden className="size-4 text-fg-3" /> : null}
                    {s.name}
                    {s.id === game.hostId ? (
                      <span className="text-[11px] text-fg-3">· {t('host')}</span>
                    ) : null}
                  </span>
                  {isHost && s.id !== game.hostId ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        call(`/seats/${encodeURIComponent(s.id)}`, 'DELETE');
                      }}
                      aria-label={t('removeSeat', { name: s.name })}
                      className="grid size-6 place-items-center rounded-[6px] text-fg-3 hover:bg-white/10"
                    >
                      <X aria-hidden className="size-3.5" />
                    </button>
                  ) : null}
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap gap-2">
              {!seated ? (
                <button
                  type="button"
                  disabled={busy || game.seats.length >= game.maxPlayers}
                  onClick={() => {
                    call('/join', 'POST');
                  }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full bg-accent-solid px-4 text-[13px] font-medium text-white disabled:opacity-50"
                >
                  <UserPlus aria-hidden className="size-4" />
                  {t('join')}
                </button>
              ) : null}
              {isHost ? (
                <>
                  <button
                    type="button"
                    disabled={busy || game.seats.length >= game.maxPlayers}
                    onClick={() => {
                      call('/bots', 'POST');
                    }}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-white/10 px-4 text-[13px] hover:bg-white/15 disabled:opacity-50"
                  >
                    <Bot aria-hidden className="size-4" />
                    {t('addBot')}
                  </button>
                  <button
                    type="button"
                    disabled={busy || game.seats.length < game.minPlayers}
                    onClick={() => {
                      call('/start', 'POST');
                    }}
                    className="h-9 rounded-full bg-accent-solid px-5 text-[13px] font-medium text-white hover:bg-accent-solid-hover disabled:opacity-50"
                  >
                    {t('start')}
                  </button>
                </>
              ) : null}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {!seated ? (
              <p className="text-center text-[12px] text-fg-3">{t('spectating')}</p>
            ) : null}
            {game.kind === 'ludo' ? (
              <LudoBoard view={game.view as LudoView} {...props} />
            ) : game.kind === 'colour-clash' ? (
              <ClashTable view={game.view as ClashView} {...props} />
            ) : game.kind === 'teen-patti' ? (
              <TeenPattiTable view={game.view as TeenPattiView} {...props} />
            ) : (
              <RummyTable view={game.view as RummyView} {...props} />
            )}
            {game.status === 'over' ? (
              <div className="space-y-2 rounded-[12px] bg-white/5 p-3">
                <p className="flex items-center gap-2 text-[14px] font-medium">
                  <Trophy aria-hidden className="size-4 text-amber-400" />
                  {game.outcome === null || game.outcome.winners.length === 0
                    ? t('ended')
                    : t('winnerIs', {
                        name: game.outcome.winners.map((w) => nameOf(game.seats, w)).join(', '),
                      })}
                </p>
                {game.seed === null ? null : (
                  <p
                    className="flex items-start gap-1.5 break-all text-[10px] text-fg-3"
                    title={t('fairHint')}
                  >
                    <ShieldCheck aria-hidden className="mt-0.5 size-3 shrink-0" />
                    {t('fair', {
                      seed: game.seed.slice(0, 16),
                      commitment: (game.commitment ?? '').slice(0, 16),
                    })}
                  </p>
                )}
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    call('', 'POST', { kind: game.kind, options: game.options });
                  }}
                  className="h-9 w-full rounded-full bg-accent-solid text-[13px] font-medium text-white hover:bg-accent-solid-hover disabled:opacity-50"
                >
                  {t('playAgain')}
                </button>
              </div>
            ) : isHost ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  if (window.confirm(t('endConfirm'))) call('', 'DELETE');
                }}
                className="mx-auto block text-[12px] text-fg-3 underline-offset-2 hover:text-fg-1 hover:underline"
              >
                {t('endGame')}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
