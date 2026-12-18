import type { ClashCard } from '@watchalong/games';
import { cardFace } from '../../lib/games';

const SIZE = {
  sm: 'h-14 w-10 text-[13px]',
  md: 'h-20 w-14 text-[16px]',
};

/** A face-up playing card, or its back. */
export function PlayingCard({
  id,
  size = 'md',
  selected = false,
  dim = false,
  wild = false,
  onClick,
  label,
}: {
  id: number | null;
  size?: keyof typeof SIZE;
  selected?: boolean;
  dim?: boolean;
  wild?: boolean;
  onClick?: () => void;
  label?: string;
}) {
  const base = `relative shrink-0 select-none rounded-[8px] border shadow-[0_6px_16px_-8px_rgb(0_0_0/0.8)] transition-transform duration-150 ${SIZE[size]}`;
  if (id === null)
    return (
      <div
        aria-hidden
        className={`${base} border-white/15 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_6px,#991b1b_6px_12px)]`}
      />
    );
  const face = cardFace(id);
  const body = (
    <>
      <span
        className={`absolute left-1.5 top-1 font-semibold leading-none ${face.red ? 'text-red-600' : 'text-zinc-900'}`}
      >
        {face.rank}
        <br />
        {face.suit}
      </span>
      <span
        className={`absolute inset-0 grid place-items-center text-[1.6em] ${face.red ? 'text-red-600' : 'text-zinc-900'}`}
      >
        {face.suit}
      </span>
      {wild ? (
        <span className="absolute bottom-0.5 right-1 text-[9px] font-bold uppercase tracking-wide text-amber-600">
          ★
        </span>
      ) : null}
    </>
  );
  const look = `${base} border-zinc-300 bg-white ${selected ? '-translate-y-2 ring-2 ring-accent' : ''} ${dim ? 'opacity-45' : ''}`;
  return onClick === undefined ? (
    <div role="img" className={look} aria-label={label ?? `${face.rank}${face.suit}`}>
      {body}
    </div>
  ) : (
    <button
      type="button"
      onClick={onClick}
      className={`${look} hover:-translate-y-1`}
      aria-label={label ?? `${face.rank}${face.suit}`}
      aria-pressed={selected}
    >
      {body}
    </button>
  );
}

const CLASH_BG: Record<string, string> = {
  red: 'bg-red-500',
  blue: 'bg-blue-500',
  green: 'bg-green-500',
  yellow: 'bg-yellow-400',
};
const CLASH_SYMBOL: Record<string, string> = {
  skip: '⊘',
  reverse: '⇄',
  draw2: '+2',
  wild: '✦',
  wild4: '+4',
};

/** A Colour Clash card. */
export function ClashCardView({
  card,
  size = 'md',
  playable = false,
  onClick,
}: {
  card: ClashCard;
  size?: keyof typeof SIZE;
  playable?: boolean;
  onClick?: () => void;
}) {
  const bg =
    card.colour === null
      ? 'bg-[conic-gradient(#ef4444_0_25%,#3b82f6_0_50%,#22c55e_0_75%,#eab308_0)]'
      : CLASH_BG[card.colour];
  const symbol = CLASH_SYMBOL[card.kind] ?? card.kind;
  const look = `relative grid shrink-0 select-none place-items-center rounded-[10px] border-2 border-white font-black text-white shadow-[0_6px_16px_-8px_rgb(0_0_0/0.8)] transition-transform duration-150 ${SIZE[size]} ${bg ?? ''}`;
  const inner = (
    <span className="grid size-[70%] place-items-center rounded-full bg-white/25 text-[1.25em] [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
      {symbol}
    </span>
  );
  const name = `${card.colour ?? 'wild'} ${card.kind}`;
  if (onClick === undefined)
    return (
      <div role="img" className={look} aria-label={name}>
        {inner}
      </div>
    );
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!playable}
      aria-label={name}
      className={`${look} ${playable ? 'hover:-translate-y-2 ring-2 ring-white/80' : 'opacity-45'}`}
    >
      {inner}
    </button>
  );
}
