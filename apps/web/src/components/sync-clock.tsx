'use client';

import { formatClock, useSharedTick } from './use-shared-clock';

/** A timestamp that advances with every other clock on the page. */
export function SyncClock({ start, className }: { start: number; className?: string }) {
  const tick = useSharedTick();
  return (
    <time className={className} suppressHydrationWarning>
      {formatClock(start + tick)}
    </time>
  );
}

/** Scrubber fill that advances with the clock (`start` of `duration` seconds). */
export function SyncProgress({ start, duration }: { start: number; duration: number }) {
  const tick = useSharedTick();
  const pct = Math.min(100, ((start + tick) / duration) * 100);
  return (
    <div className="h-1 w-full rounded-full bg-white/15">
      <div
        className="relative h-full rounded-full bg-accent"
        style={{ width: `${pct.toFixed(3)}%` }}
      >
        <span className="absolute -right-1.5 -top-1 size-3 rounded-full border-2 border-white bg-accent" />
      </div>
    </div>
  );
}
