'use client';

import {
  CLASH_COLOURS,
  rankOf,
  type ClashColour,
  type ClashMove,
  type ClashView,
  type RummyMove,
  type RummyView,
  type TeenPattiMove,
  type TeenPattiView,
} from '@watchalong/games';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { cardFace, nameOf, type Seat } from '../../lib/games';
import { ClashCardView, PlayingCard } from './cards';

const pill = 'h-9 rounded-full px-4 text-[13px] font-medium transition-colors disabled:opacity-50';
const primary = `${pill} bg-accent-solid text-white hover:bg-accent-solid-hover`;
const quiet = `${pill} bg-white/10 text-fg-1 hover:bg-white/15`;

function Opponents({
  seats,
  me,
  turn,
  info,
}: {
  seats: Seat[];
  me: string | null;
  turn: string | undefined;
  info: (id: string) => string;
}) {
  return (
    <ul className="flex flex-wrap justify-center gap-2">
      {seats
        .filter((s) => s.id !== me)
        .map((s) => (
          <li
            key={s.id}
            className={`rounded-[10px] px-2.5 py-1.5 text-[12px] ${s.id === turn ? 'bg-accent/20 ring-1 ring-accent' : 'bg-white/5'}`}
          >
            <span className="font-medium">{s.name}</span>
            <span className="ml-1.5 text-fg-3">{info(s.id)}</span>
          </li>
        ))}
    </ul>
  );
}

const COLOUR_DOT: Record<ClashColour, string> = {
  red: 'bg-red-500',
  blue: 'bg-blue-500',
  green: 'bg-green-500',
  yellow: 'bg-yellow-400',
};

export function ClashTable({
  view,
  seats,
  me,
  busy,
  onMove,
}: {
  view: ClashView;
  seats: Seat[];
  me: string | null;
  busy: boolean;
  onMove: (move: ClashMove) => void;
}) {
  const t = useTranslations('games');
  const [choosing, setChoosing] = useState<number | null>(null);
  const turn = view.players[view.turn]?.id;
  const myTurn = turn === me && view.phase !== 'over';

  return (
    <div className="flex flex-col items-center gap-4">
      <Opponents
        seats={seats}
        me={me}
        turn={turn}
        info={(id) => t('cardsLeft', { count: view.players.find((p) => p.id === id)?.cards ?? 0 })}
      />
      <div className="flex items-center gap-5">
        <button
          type="button"
          disabled={!myTurn || busy || view.phase !== 'play'}
          onClick={() => {
            onMove({ type: 'draw' });
          }}
          className="relative disabled:cursor-default"
          aria-label={t('draw')}
        >
          <PlayingCard id={null} />
          <span className="absolute -bottom-2 -right-2 rounded-full bg-black/70 px-1.5 text-[11px]">
            {view.drawCount}
          </span>
        </button>
        <ClashCardView card={view.top} />
        <div className="flex flex-col items-center gap-1 text-[11px] text-fg-3">
          <span className={`size-5 rounded-full ring-2 ring-white/70 ${COLOUR_DOT[view.colour]}`} />
          {view.direction === 1 ? '↻' : '↺'}
        </div>
      </div>
      <p className="text-[13px] text-fg-2">
        {view.phase === 'over'
          ? t('winnerIs', { name: nameOf(seats, view.winner) })
          : myTurn
            ? view.phase === 'drawn'
              ? t('playDrawn')
              : t('yourTurn')
            : t('turnOf', { name: nameOf(seats, turn) })}
      </p>
      {choosing === null ? null : (
        <div className="flex items-center gap-2" role="group" aria-label={t('chooseColour')}>
          {CLASH_COLOURS.map((colour) => (
            <button
              key={colour}
              type="button"
              aria-label={colour}
              onClick={() => {
                onMove({ type: 'play', card: choosing, colour });
                setChoosing(null);
              }}
              className={`size-9 rounded-full ring-2 ring-white/70 hover:scale-110 ${COLOUR_DOT[colour]}`}
            />
          ))}
        </div>
      )}
      <div className="flex max-w-full flex-wrap justify-center gap-1.5 px-1 pt-2">
        {view.hand.map((card) => (
          <ClashCardView
            key={card.id}
            card={card}
            size="sm"
            playable={myTurn && !busy && view.playable.includes(card.id)}
            onClick={() => {
              if (card.colour === null) setChoosing(card.id);
              else onMove({ type: 'play', card: card.id });
            }}
          />
        ))}
      </div>
      {myTurn && view.phase === 'drawn' ? (
        <button
          type="button"
          className={quiet}
          disabled={busy}
          onClick={() => {
            onMove({ type: 'pass' });
          }}
        >
          {t('pass')}
        </button>
      ) : null}
    </div>
  );
}

export function TeenPattiTable({
  view,
  seats,
  me,
  busy,
  onMove,
}: {
  view: TeenPattiView;
  seats: Seat[];
  me: string | null;
  busy: boolean;
  onMove: (move: TeenPattiMove) => void;
}) {
  const t = useTranslations('games');
  const turn = view.players[view.turn]?.id;
  const mine = view.players.find((p) => p.id === me);
  const myTurn = turn === me && view.phase !== 'over';
  const last = view.results.at(-1);

  return (
    <div className="flex flex-col items-center gap-4">
      <Opponents
        seats={seats}
        me={me}
        turn={turn}
        info={(id) => {
          const p = view.players.find((x) => x.id === id);
          if (p === undefined) return '';
          const state = p.out ? t('out') : p.folded ? t('packed') : p.seen ? t('seen') : t('blind');
          return `${String(p.chips)} · ${state}`;
        }}
      />
      <div className="flex flex-col items-center rounded-full bg-emerald-900/40 px-8 py-4 ring-1 ring-emerald-500/30">
        <span className="text-[11px] uppercase tracking-wider text-emerald-300/80">{t('pot')}</span>
        <span className="text-[26px] font-semibold tabular-nums">{view.pot}</span>
        <span className="text-[11px] text-fg-3">
          {t('roundOf', { round: view.round, rounds: view.options.rounds })} ·{' '}
          {t('stake', { stake: view.stake })}
        </span>
      </div>
      {last?.round === view.round - 1 && view.phase !== 'over' ? (
        <p className="text-center text-[12px] text-fg-3">
          {t('roundWon', {
            names: last.winners.map((w) => nameOf(seats, w)).join(', '),
            pot: last.pot,
          })}
          {last.shown.length > 0
            ? ` · ${last.shown.map((s) => `${nameOf(seats, s.player)}: ${s.hand}`).join(' · ')}`
            : ''}
        </p>
      ) : null}
      <div className="flex gap-2">
        {view.hand === null
          ? [0, 1, 2].map((i) => <PlayingCard key={i} id={null} />)
          : view.hand.map((c) => <PlayingCard key={c} id={c} />)}
      </div>
      {mine === undefined ? null : (
        <p className="text-[13px] text-fg-2">
          {t('yourChips', { chips: mine.chips })}
          {view.phase === 'over' ? ` · ${t('winnerIs', { name: nameOf(seats, view.winner) })}` : ''}
          {!myTurn && view.phase !== 'over'
            ? ` · ${t('turnOf', { name: nameOf(seats, turn) })}`
            : ''}
        </p>
      )}
      {mine !== undefined && !mine.seen && !mine.folded && !mine.out && view.phase !== 'over' ? (
        <button
          type="button"
          className={quiet}
          disabled={busy}
          onClick={() => {
            onMove({ type: 'see' });
          }}
        >
          {t('seeCards')}
        </button>
      ) : null}
      {myTurn ? (
        <div className="flex flex-wrap justify-center gap-2">
          <button
            type="button"
            className={primary}
            disabled={busy}
            onClick={() => {
              onMove({ type: 'chaal' });
            }}
          >
            {t('chaal', { cost: view.cost ?? 0 })}
          </button>
          <button
            type="button"
            className={quiet}
            disabled={busy || (mine?.chips ?? 0) < (view.cost ?? 0) * 2}
            onClick={() => {
              onMove({ type: 'chaal', raise: true });
            }}
          >
            {t('raise', { cost: (view.cost ?? 0) * 2 })}
          </button>
          {view.canShow ? (
            <button
              type="button"
              className={quiet}
              disabled={busy}
              onClick={() => {
                onMove({ type: 'show' });
              }}
            >
              {t('show')}
            </button>
          ) : null}
          <button
            type="button"
            className={quiet}
            disabled={busy}
            onClick={() => {
              onMove({ type: 'pack' });
            }}
          >
            {t('pack')}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function RummyTable({
  view,
  seats,
  me,
  busy,
  onMove,
}: {
  view: RummyView;
  seats: Seat[];
  me: string | null;
  busy: boolean;
  onMove: (move: RummyMove) => void;
}) {
  const t = useTranslations('games');
  const [picked, setPicked] = useState<number | null>(null);
  const turn = view.players[view.turn]?.id;
  const mine = view.players.find((p) => p.id === me);
  const myTurn = turn === me && view.phase !== 'over' && mine?.status === 'playing';
  const joker = cardFace(view.jokerCard);
  // Show the solver's grouping for 13 cards; with 14 in hand, sort by suit and rank.
  const groups =
    view.groups.length > 0 && view.hand.length <= 13
      ? view.groups
      : [[...view.hand].sort((a, b) => (a % 52) - (b % 52))];
  const choice = picked !== null && view.hand.includes(picked) ? picked : null;

  return (
    <div className="flex flex-col items-center gap-4">
      <Opponents
        seats={seats}
        me={me}
        turn={turn}
        info={(id) => {
          const p = view.players.find((x) => x.id === id);
          if (p === undefined) return '';
          return p.status === 'playing'
            ? t('cardsLeft', { count: p.cards })
            : t(`rummy_${p.status}`, { points: p.score ?? 0 });
        }}
      />
      <div className="flex items-end gap-4">
        <button
          type="button"
          disabled={!myTurn || busy || view.phase !== 'draw'}
          onClick={() => {
            onMove({ type: 'draw', from: 'stock' });
          }}
          className="relative"
          aria-label={t('drawStock')}
        >
          <PlayingCard id={null} />
          <span className="absolute -bottom-2 -right-2 rounded-full bg-black/70 px-1.5 text-[11px]">
            {view.stockCount}
          </span>
        </button>
        {view.top === null ? (
          <div className="h-20 w-14 rounded-[8px] border border-dashed border-white/20" />
        ) : (
          <PlayingCard
            id={view.top}
            wild={rankOf(view.top) === view.joker}
            label={t('drawDiscard')}
            {...(myTurn && !busy && view.phase === 'draw'
              ? {
                  onClick: () => {
                    onMove({ type: 'draw', from: 'discard' });
                  },
                }
              : {})}
          />
        )}
        <div className="flex flex-col items-center gap-1">
          <PlayingCard id={view.jokerCard} size="sm" />
          <span className="text-[10px] text-fg-3">{t('jokerIs', { rank: joker.rank })}</span>
        </div>
      </div>
      <p className="text-[13px] text-fg-2">
        {view.phase === 'over'
          ? t('winnerIs', { name: nameOf(seats, view.winner) })
          : myTurn
            ? view.phase === 'draw'
              ? t('drawPrompt')
              : t('discardPrompt')
            : t('turnOf', { name: nameOf(seats, turn) })}
        {mine === undefined ? '' : ` · ${t('points', { points: view.points })}`}
      </p>
      <div className="flex max-w-full flex-wrap justify-center gap-3">
        {groups.map((group) => (
          <div key={group.join('-')} className="flex rounded-[10px] bg-white/5 p-1.5 pr-5">
            {group.map((c) => (
              <div key={c} className="-mr-4 last:mr-0">
                <PlayingCard
                  id={c}
                  size="sm"
                  wild={rankOf(c) === view.joker}
                  selected={choice === c}
                  {...(myTurn && view.phase === 'discard'
                    ? {
                        onClick: () => {
                          setPicked(choice === c ? null : c);
                        },
                      }
                    : {})}
                />
              </div>
            ))}
          </div>
        ))}
      </div>
      {myTurn ? (
        <div className="flex flex-wrap justify-center gap-2">
          {view.phase === 'discard' ? (
            <>
              <button
                type="button"
                className={primary}
                disabled={busy || choice === null}
                onClick={() => {
                  if (choice !== null) onMove({ type: 'discard', card: choice });
                  setPicked(null);
                }}
              >
                {t('discard')}
              </button>
              <button
                type="button"
                className={quiet}
                disabled={busy || choice === null}
                onClick={() => {
                  if (choice !== null && window.confirm(t('declareConfirm')))
                    onMove({ type: 'declare', card: choice });
                  setPicked(null);
                }}
              >
                {t('declare')}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={quiet}
              disabled={busy}
              onClick={() => {
                onMove({ type: 'drop' });
              }}
            >
              {t('drop')}
            </button>
          )}
        </div>
      ) : null}
      {view.phase === 'over' ? (
        <ul className="w-full space-y-1 text-[12px]">
          {view.players.map((p) => (
            <li
              key={p.id}
              className="flex items-center justify-between gap-2 rounded-[8px] bg-white/5 px-2 py-1"
            >
              <span>{nameOf(seats, p.id)}</span>
              <span className="tabular-nums text-fg-2">
                {t('points', { points: p.score ?? 0 })}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}
