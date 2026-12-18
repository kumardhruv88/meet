'use client';

import { COLOURS, SAFE, type Colour, type LudoMove, type LudoView } from '@watchalong/games';
import { useTranslations } from 'next-intl';
import { LUDO_COLOURS, ludoSpot, nameOf, TRACK_CELLS, type Seat } from '../../lib/games';

const YARDS: Record<Colour, [number, number]> = {
  red: [0, 0],
  green: [9, 0],
  yellow: [9, 9],
  blue: [0, 9],
};
const START_INDEX: Record<Colour, number> = { red: 0, green: 13, yellow: 26, blue: 39 };
const HOME_CELLS: Record<Colour, [number, number][]> = {
  red: [1, 2, 3, 4, 5].map((n) => [n, 7]),
  green: [1, 2, 3, 4, 5].map((n) => [7, n]),
  yellow: [9, 10, 11, 12, 13].map((n) => [n, 7]),
  blue: [9, 10, 11, 12, 13].map((n) => [7, n]),
};
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [
    [0, 0],
    [2, 2],
  ],
  3: [
    [0, 0],
    [1, 1],
    [2, 2],
  ],
  4: [
    [0, 0],
    [2, 0],
    [0, 2],
    [2, 2],
  ],
  5: [
    [0, 0],
    [2, 0],
    [1, 1],
    [0, 2],
    [2, 2],
  ],
  6: [
    [0, 0],
    [2, 0],
    [0, 1],
    [2, 1],
    [0, 2],
    [2, 2],
  ],
};

export function Die({ value, rolling = false }: { value: number | null; rolling?: boolean }) {
  return (
    <svg
      viewBox="0 0 3.6 3.6"
      className={`size-12 drop-shadow ${rolling ? 'animate-spin' : ''}`}
      {...(value === null ? { 'aria-hidden': true } : { role: 'img', 'aria-label': String(value) })}
    >
      <rect x="0.1" y="0.1" width="3.4" height="3.4" rx="0.7" fill="#fff" />
      {(PIPS[value ?? 0] ?? []).map(([x, y]) => (
        <circle
          key={`${String(x)}${String(y)}`}
          cx={0.8 + x}
          cy={0.8 + y}
          r="0.32"
          fill="#18181b"
        />
      ))}
    </svg>
  );
}

/**
 * The Ludo board as one SVG in cell units (15×15). Tokens glide between
 * squares with a CSS transition; the mover's legal tokens pulse and are
 * clickable.
 */
export function LudoBoard({
  view,
  seats,
  me,
  busy,
  onMove,
}: {
  view: LudoView;
  seats: Seat[];
  me: string | null;
  busy: boolean;
  onMove: (move: LudoMove) => void;
}) {
  const t = useTranslations('games');
  const current = view.players[view.turn];
  const myTurn = current?.id === me && view.phase !== 'over';
  const inPlay = new Set(view.players.map((p) => p.colour));

  // Stack tokens that share a square side by side.
  const tokens = view.players.flatMap((p) =>
    p.tokens.map((pos, i) => ({
      colour: p.colour,
      player: p.id,
      active: p.active,
      pos,
      i,
      spot: ludoSpot(p.colour, pos, i),
    })),
  );
  const crowd = new Map<string, number>();
  const offsets = tokens.map((tk) => {
    if (tk.pos < 0 || tk.pos >= 56) return 0;
    const k = tk.spot.join(',');
    const n = crowd.get(k) ?? 0;
    crowd.set(k, n + 1);
    return n;
  });

  return (
    <div className="flex flex-col items-center gap-3">
      <svg
        viewBox="0 0 15 15"
        className="aspect-square w-full max-w-[380px] rounded-[14px] bg-[#f5efe6] shadow-[0_20px_50px_-20px_rgb(0_0_0/0.9)]"
        role="img"
        aria-label={t('ludoBoard')}
      >
        {COLOURS.map((c) => {
          const [x, y] = YARDS[c];
          return (
            <g key={c} opacity={inPlay.has(c) ? 1 : 0.35}>
              <rect x={x} y={y} width="6" height="6" fill={LUDO_COLOURS[c]} />
              <rect x={x + 0.9} y={y + 0.9} width="4.2" height="4.2" rx="0.5" fill="#fff" />
              {[0, 1, 2, 3].map((i) => (
                <circle
                  key={i}
                  cx={x + 2 + (i % 2) * 2}
                  cy={y + 2 + Math.floor(i / 2) * 2}
                  r="0.55"
                  fill={LUDO_COLOURS[c]}
                  opacity="0.25"
                />
              ))}
              {HOME_CELLS[c].map(([hx, hy]) => (
                <rect
                  key={`${String(hx)}-${String(hy)}`}
                  x={hx}
                  y={hy}
                  width="1"
                  height="1"
                  fill={LUDO_COLOURS[c]}
                  stroke="#00000022"
                  strokeWidth="0.03"
                />
              ))}
            </g>
          );
        })}
        {TRACK_CELLS.map(([x, y], i) => {
          const start = COLOURS.find((c) => START_INDEX[c] === i);
          return (
            <g key={i}>
              <rect
                x={x}
                y={y}
                width="1"
                height="1"
                fill={start === undefined ? '#fff' : LUDO_COLOURS[start]}
                stroke="#00000022"
                strokeWidth="0.03"
              />
              {SAFE.has(i) && start === undefined ? (
                <text x={x + 0.5} y={y + 0.72} textAnchor="middle" fontSize="0.62" fill="#a1a1aa">
                  ★
                </text>
              ) : null}
            </g>
          );
        })}
        {/* Home triangles */}
        <polygon points="6,6 7.5,7.5 6,9" fill={LUDO_COLOURS.red} />
        <polygon points="6,6 7.5,7.5 9,6" fill={LUDO_COLOURS.green} />
        <polygon points="9,6 7.5,7.5 9,9" fill={LUDO_COLOURS.yellow} />
        <polygon points="6,9 7.5,7.5 9,9" fill={LUDO_COLOURS.blue} />

        {tokens.map((tk, n) => {
          const movable = myTurn && tk.player === me && view.movable.includes(tk.i);
          const shift = (offsets[n] ?? 0) * 0.22;
          const [x, y] = tk.spot;
          return (
            <g
              key={`${tk.colour}-${String(tk.i)}`}
              style={{
                transform: `translate(${String(x + shift)}px, ${String(y - shift)}px)`,
                transition: 'transform 320ms cubic-bezier(.2,.8,.2,1)',
              }}
              opacity={tk.active ? 1 : 0.4}
            >
              {movable ? (
                <circle
                  r="0.62"
                  fill="none"
                  stroke="#18181b"
                  strokeWidth="0.08"
                  className="animate-pulse"
                />
              ) : null}
              <circle r="0.4" fill={LUDO_COLOURS[tk.colour]} stroke="#fff" strokeWidth="0.1" />
              <circle r="0.15" fill="#ffffff99" />
              {movable ? (
                <circle
                  r="0.7"
                  fill="transparent"
                  className="cursor-pointer"
                  role="button"
                  aria-label={t('moveToken', { n: tk.i + 1 })}
                  onClick={() => {
                    if (!busy) onMove({ type: 'move', token: tk.i });
                  }}
                />
              ) : null}
            </g>
          );
        })}
      </svg>

      <div className="flex w-full items-center justify-between gap-3 rounded-[12px] bg-white/5 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="size-3 shrink-0 rounded-full"
            style={{ background: current === undefined ? '#999' : LUDO_COLOURS[current.colour] }}
          />
          <span className="truncate text-[13px]">
            {view.phase === 'over'
              ? t('winnerIs', { name: nameOf(seats, view.winner) })
              : myTurn
                ? t('yourTurn')
                : t('turnOf', { name: nameOf(seats, current?.id) })}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Die value={view.dice ?? (view.last?.type === 'roll' ? view.last.value : null)} />
          {myTurn && view.phase === 'roll' ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onMove({ type: 'roll' });
              }}
              className="h-10 rounded-full bg-accent-solid px-4 text-[14px] font-medium text-white hover:bg-accent-solid-hover disabled:opacity-50"
            >
              {t('roll')}
            </button>
          ) : null}
        </div>
      </div>
      {myTurn && view.phase === 'move' ? (
        <p className="text-[12px] text-fg-3">{t('pickToken')}</p>
      ) : null}
    </div>
  );
}
