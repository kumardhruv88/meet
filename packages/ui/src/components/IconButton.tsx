import type { ComponentProps, ReactNode } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface IconButtonProps extends Omit<ComponentProps<'button'>, 'children' | 'aria-label'> {
  /** Accessible name; required because the button shows only an icon. */
  label: string;
  icon: ReactNode;
  size?: 'sm' | 'md' | 'lg';
  /** Toggle buttons (mic, camera) expose their state via aria-pressed. */
  pressed?: boolean;
  /** Use the accent style, e.g. for a muted mic or "leave". */
  tone?: 'neutral' | 'accent';
}

const sizes = { sm: 'size-8', md: 'size-10', lg: 'size-12' } as const;

export function IconButton({
  label,
  icon,
  size = 'md',
  pressed,
  tone = 'neutral',
  className,
  type,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      aria-pressed={pressed}
      className={cn(
        'inline-flex shrink-0 items-center justify-center rounded-full transition-colors duration-[120ms] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-5',
        tone === 'accent'
          ? 'bg-accent-solid text-white hover:bg-accent-solid-hover'
          : 'wa-glass text-fg-1 hover:bg-surface-2 aria-pressed:bg-surface-3',
        sizes[size],
        focusRing,
        className,
      )}
      {...props}
    >
      <span aria-hidden="true" className="contents">
        {icon}
      </span>
    </button>
  );
}
