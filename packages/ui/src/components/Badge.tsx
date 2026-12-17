import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

export type BadgeTone = 'neutral' | 'accent' | 'success' | 'warning' | 'info' | 'violet';

const tones: Record<BadgeTone, string> = {
  neutral: 'bg-surface-3 text-fg-2',
  accent: 'bg-accent-soft text-accent',
  success: 'bg-success/18 text-success',
  warning: 'bg-warning/18 text-warning',
  info: 'bg-info/18 text-info',
  violet: 'bg-violet/18 text-violet',
};

export interface BadgeProps extends ComponentProps<'span'> {
  tone?: BadgeTone;
}

/** Small status label ("Host", "Synced", "2 s behind"). */
export function Badge({ tone = 'neutral', className, ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-[11px] font-semibold leading-[14px] tracking-[0.02em]',
        tones[tone],
        className,
      )}
      {...props}
    />
  );
}

export interface LiveBadgeProps extends Omit<ComponentProps<'span'>, 'children'> {
  /** Elapsed time, e.g. "00:32:51". */
  time?: string;
}

/** Red "LIVE" pill with a pulsing dot and optional tabular timer. */
export function LiveBadge({ time, className, ...props }: LiveBadgeProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full bg-accent-solid px-2 py-0.5 text-[11px] font-semibold text-white tabular-nums',
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="size-1.5 animate-live-pulse rounded-full bg-white" />
      LIVE
      {time === undefined ? null : <span className="font-medium">{time}</span>}
    </span>
  );
}
