'use client';

import { useSharedTick } from './use-shared-clock';
import { SyncClock } from './sync-clock';

/*
 * The landing demo's "live" layer. Everything is derived from the one shared tick, so the chat,
 * reactions and speaker ring move in step with the clocks, and all of it stays still (tick 0)
 * under prefers-reduced-motion.
 */

export interface ChatLine {
  who: string;
  text: string;
}

const NAME_COLORS: Record<string, string> = {
  Priya: 'text-[#ff8a8a]',
  Arjun: 'text-[#ffb38a]',
  Sara: 'text-[#a7c4ff]',
  Kabir: 'text-[#ffd08a]',
};

const MESSAGE_EVERY = 4; // seconds between chat messages
const VISIBLE = 5;
const FIRST = 3; // messages already on screen at load

export function LiveChat({ script, typing }: { script: ChatLine[]; typing: string }) {
  const tick = useSharedTick();
  const count = FIRST + Math.floor(tick / MESSAGE_EVERY);
  const shown = Array.from(
    { length: Math.min(count, VISIBLE) },
    (_, i) => count - Math.min(count, VISIBLE) + i,
  );
  const next = script[count % script.length];
  const isTyping = tick > 0 && tick % MESSAGE_EVERY >= 2 && next !== undefined;

  return (
    <div className="relative flex h-[17rem] flex-col justify-end overflow-hidden [mask-image:linear-gradient(to_bottom,transparent,black_28%)]">
      <ul className="space-y-3 text-[11.5px] leading-snug">
        {shown.map((n) => {
          const line = script[n % script.length];
          if (line === undefined) return null;
          return (
            <li key={n} className={n >= FIRST ? 'wa-chat-in' : undefined}>
              <span className={`font-medium ${NAME_COLORS[line.who] ?? 'text-fg-1'}`}>
                {line.who}
              </span>{' '}
              <span className="text-fg-2">{line.text}</span>
            </li>
          );
        })}
      </ul>
      <p
        className={`mt-3 h-4 text-[10.5px] text-fg-3 transition-opacity duration-300 ${isTyping ? 'opacity-100' : 'opacity-0'}`}
      >
        {next === undefined ? null : typing.replace('{name}', next.who)}
      </p>
    </div>
  );
}

const EMOJI = ['❤️', '😂', '🔥', '😮', '👏', '🍿'];
const REACT_EVERY = 3;

/** Emoji reactions floating up over the shared screen. */
export function FloatingReactions() {
  const tick = useSharedTick();
  if (tick === 0) return null;
  // The last three reactions, each living ~3 s; keys are the tick they were sent on.
  const sent = [0, 1, 2].map((back) => Math.floor(tick / REACT_EVERY) - back).filter((n) => n > 0);
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0">
      {sent.map((n) => (
        <span
          key={n}
          className="wa-float absolute bottom-[16%] text-[22px] drop-shadow-[0_4px_10px_rgb(0_0_0/0.6)]"
          style={{ left: `${String(62 + ((n * 37) % 30))}%` }}
        >
          {EMOJI[n % EMOJI.length]}
        </span>
      ))}
    </div>
  );
}

export interface Viewer {
  name: string;
  initials: string;
}

const SPEAK_EVERY = 5;

/** The "Watching" list: everyone's clock ticks together and the speaking ring moves around. */
export function Viewers({
  viewers,
  start,
  you,
  speaking,
}: {
  viewers: readonly Viewer[];
  start: number;
  you: string;
  speaking: string;
}) {
  const tick = useSharedTick();
  const speaker = tick === 0 ? -1 : 1 + (Math.floor(tick / SPEAK_EVERY) % (viewers.length - 1));
  return (
    <ul className="space-y-1.5">
      {viewers.map((v, i) => {
        const me = i === 0;
        const talking = i === speaker;
        return (
          <li
            key={v.name}
            className={
              me
                ? 'flex items-center gap-2 rounded-[10px] bg-accent px-2.5 py-2 text-[12px] text-white shadow-[0_8px_24px_-8px_rgb(255_69_69/0.7)]'
                : `wa-tile flex items-center gap-2 px-2.5 py-2 text-[12px] text-fg-1 transition-shadow duration-500 ${talking ? 'shadow-[inset_0_0_0_1px_rgb(255_69_69/0.7),0_0_18px_-4px_rgb(255_69_69/0.6)]' : ''}`
            }
          >
            <span
              className={`grid size-6 place-items-center rounded-full text-[10px] font-semibold transition-shadow duration-500 ${me ? 'bg-white/25' : 'bg-white/10 text-fg-2'} ${talking ? 'shadow-[0_0_0_2px_#ff4545]' : ''}`}
            >
              {v.initials}
            </span>
            <span className="flex-1 truncate">{me ? `${v.name} (${you})` : v.name}</span>
            {talking ? (
              <span className="flex h-3 items-end gap-[2px]" title={speaking}>
                <span className="wa-eq w-[2px] rounded-full bg-accent" />
                <span className="wa-eq w-[2px] rounded-full bg-accent [animation-delay:-0.3s]" />
                <span className="wa-eq w-[2px] rounded-full bg-accent [animation-delay:-0.6s]" />
              </span>
            ) : (
              <SyncClock
                start={start}
                className={`text-[10px] tabular-nums ${me ? 'text-white/85' : 'text-fg-3'}`}
              />
            )}
          </li>
        );
      })}
    </ul>
  );
}
