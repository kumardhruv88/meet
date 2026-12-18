import {
  Check,
  Dices,
  FileVideo,
  Lock,
  MonitorPlay,
  Pause,
  Play,
  Radio,
  RefreshCw,
  Upload,
} from 'lucide-react';
import type { ReactNode } from 'react';

/**
 * Small illustrations for the landing page: pure markup + CSS, decorative only
 * (aria-hidden), so they cost no images and stay sharp at any size.
 */

function Frame({ children }: { children: ReactNode }) {
  return (
    <div
      aria-hidden
      className="relative flex h-32 items-center justify-center overflow-hidden rounded-[10px] border border-white/[0.06] bg-black/35"
    >
      {children}
    </div>
  );
}

const DOTS = ['bg-rose-400', 'bg-amber-300', 'bg-sky-300'] as const;

function YouTubeArt() {
  return (
    <Frame>
      <div className="w-[78%]">
        <div className="mx-auto grid h-12 w-20 place-items-center rounded-[10px] bg-accent-solid shadow-[0_8px_24px_-8px_rgb(255_69_69/0.9)]">
          <Play className="ml-0.5 size-5 fill-white text-white" />
        </div>
        <div className="mt-4 space-y-1.5">
          {DOTS.map((c) => (
            <div key={c} className="relative h-1 rounded-full bg-white/10">
              <div className="wa-art-progress h-full rounded-full bg-accent/80" />
              <span
                className={`wa-art-head absolute top-1/2 size-2.5 -translate-y-1/2 rounded-full ring-2 ring-black ${c}`}
              />
            </div>
          ))}
        </div>
      </div>
    </Frame>
  );
}

function ScreenArt() {
  return (
    <Frame>
      <div className="relative w-[62%] rounded-[8px] border border-white/15 bg-white/[0.04]">
        <div className="flex gap-1 border-b border-white/10 px-2 py-1.5">
          <span className="h-1.5 w-8 rounded-full bg-accent/70" />
          <span className="h-1.5 w-6 rounded-full bg-white/15" />
        </div>
        <div className="grid h-14 place-items-center">
          <MonitorPlay className="size-6 text-fg-2" />
        </div>
      </div>
      <div className="absolute right-[9%] flex h-10 items-end gap-[3px]">
        {[0, 120, 240, 360, 80].map((d) => (
          <span
            key={d}
            className="wa-eq h-1/2 w-[3px] rounded-full bg-accent"
            style={{ animationDelay: `${String(d)}ms` }}
          />
        ))}
      </div>
    </Frame>
  );
}

function StreamingArt() {
  return (
    <Frame>
      <div className="flex items-center gap-2">
        {DOTS.map((c, i) => (
          <div key={c} className="flex items-center gap-2">
            <div className="w-14 rounded-[6px] border border-white/15 bg-white/[0.04] p-1.5">
              <div className="grid h-8 place-items-center rounded-[4px] bg-black/50">
                <Lock className="size-3.5 text-fg-3" />
              </div>
              <span className={`mx-auto mt-1.5 block size-2 rounded-full ${c}`} />
            </div>
            {i < 2 ? <RefreshCw className="wa-art-spin size-3.5 text-accent" /> : null}
          </div>
        ))}
      </div>
    </Frame>
  );
}

function FilesArt() {
  return (
    <Frame>
      <div className="flex items-center gap-5">
        <div className="relative grid size-16 place-items-center rounded-[10px] border border-white/15 bg-white/[0.04]">
          <FileVideo className="size-7 text-fg-2" />
          <span className="absolute -bottom-2 rounded-[4px] bg-accent-solid px-1.5 text-[10px] font-semibold text-white">
            MP4
          </span>
        </div>
        <Upload className="wa-art-bob size-5 text-accent" />
        <div className="flex -space-x-2">
          {DOTS.map((c) => (
            <span key={c} className={`size-7 rounded-full ring-2 ring-black ${c}`} />
          ))}
        </div>
      </div>
    </Frame>
  );
}

function GamesArt() {
  return (
    <Frame>
      <div className="relative h-20 w-32">
        <div className="absolute left-3 top-2 h-16 w-11 -rotate-12 rounded-[6px] border border-white/20 bg-white/90 p-1 text-[11px] font-bold text-rose-600">
          A♥
        </div>
        <div className="absolute left-9 top-1 h-16 w-11 rotate-6 rounded-[6px] border border-white/20 bg-white/90 p-1 text-[11px] font-bold text-zinc-900">
          K♠
        </div>
        <Dices className="wa-art-bob absolute right-0 top-6 size-9 text-accent" />
      </div>
    </Frame>
  );
}

function LiveArt() {
  return (
    <Frame>
      <div className="flex flex-col items-center gap-3">
        <span className="flex items-center gap-1.5 rounded-full bg-accent-solid px-2.5 py-1 text-[11px] font-semibold text-white">
          <span className="wa-live-dot size-1.5 rounded-full bg-white" />
          LIVE
        </span>
        <div className="flex items-center gap-1.5">
          {['Twitch', 'YouTube', 'Kick'].map((p) => (
            <span
              key={p}
              className="flex items-center gap-1 rounded-full border border-white/12 bg-white/[0.05] px-2 py-0.5 text-[11px] text-fg-2"
            >
              <Radio className="size-3 text-accent" />
              {p}
            </span>
          ))}
        </div>
      </div>
    </Frame>
  );
}

export const SOURCE_ART = {
  youtube: YouTubeArt,
  screen: ScreenArt,
  streaming: StreamingArt,
  files: FilesArt,
  games: GamesArt,
  live: LiveArt,
} as const;

export type SourceKey = keyof typeof SOURCE_ART;

/** Visuals for the four sync steps, in order. */
export function SyncArt({ step }: { step: number }) {
  if (step === 0)
    return (
      <Frame>
        <div className="text-center">
          <p className="text-3xl font-semibold tabular-nums tracking-[-0.03em] text-fg-1">0.8s</p>
          <div className="mx-auto mt-2 h-1 w-24 overflow-hidden rounded-full bg-white/10">
            <div className="wa-art-countdown h-full rounded-full bg-accent" />
          </div>
        </div>
      </Frame>
    );
  if (step === 1)
    return (
      <Frame>
        <div className="flex w-[72%] gap-2">
          <div className="flex flex-col justify-between py-px">
            {DOTS.map((c) => (
              <span key={c} className={`size-2 rounded-full ${c}`} />
            ))}
          </div>
          <div className="relative flex-1 space-y-2.5 py-0.5">
            {DOTS.map((c) => (
              <div key={c} className="h-1 rounded-full bg-white/10">
                <div className="h-full w-[58%] rounded-full bg-accent/80" />
              </div>
            ))}
            <span className="absolute -bottom-1 -top-1 left-[58%] w-px bg-white/70" />
          </div>
        </div>
      </Frame>
    );
  if (step === 2)
    return (
      <Frame>
        <div className="flex items-center gap-3">
          <svg viewBox="0 0 120 40" className="h-10 w-28">
            <path
              d="M0 30 C 20 30, 30 8, 60 14 S 100 20, 120 20"
              fill="none"
              stroke="rgb(255 255 255 / 0.25)"
              strokeWidth="2"
              strokeDasharray="4 4"
            />
            <path
              className="wa-art-draw"
              d="M0 20 L120 20"
              fill="none"
              stroke="#ff4545"
              strokeWidth="2.5"
              strokeLinecap="round"
            />
          </svg>
          <span className="rounded-full border border-accent/40 bg-accent/10 px-2 py-0.5 text-xs font-medium tabular-nums text-accent">
            1.04×
          </span>
        </div>
      </Frame>
    );
  return (
    <Frame>
      <div className="flex items-center gap-3">
        <span className="grid size-9 place-items-center rounded-full bg-white/10">
          <Pause className="size-4 text-fg-1" />
        </span>
        <div className="text-[12px] leading-snug">
          <p className="text-fg-1">Waiting for Kabir</p>
          <p className="flex items-center gap-1 text-fg-3">
            <Check className="size-3 text-emerald-400" /> 3 of 4 ready
          </p>
        </div>
      </div>
    </Frame>
  );
}
