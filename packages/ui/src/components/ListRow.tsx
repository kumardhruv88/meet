import type { ComponentProps, ReactNode } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface ListRowProps extends Omit<ComponentProps<'button'>, 'value'> {
  icon?: ReactNode;
  /** Trailing value in secondary text (e.g. "1080p", "Fade"). */
  value?: ReactNode;
  /** Keyboard shortcut hint (e.g. "⌘1"). */
  shortcut?: string;
  /** Trailing element such as a badge or toggle. */
  trailing?: ReactNode;
  /** Highlights the row as the active choice (accent fill). */
  selected?: boolean;
}

/** Selectable row used in menus, settings and source pickers. */
export function ListRow({
  icon,
  value,
  shortcut,
  trailing,
  selected = false,
  className,
  children,
  type,
  ...props
}: ListRowProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-pressed={selected}
      className={cn(
        'flex h-11 w-full items-center gap-3 rounded-md px-3 text-left text-sm font-medium transition-colors duration-[120ms] disabled:pointer-events-none disabled:opacity-50',
        selected
          ? 'bg-accent-solid text-white shadow-accent'
          : 'border border-line bg-surface-1 text-fg-1 hover:bg-surface-2 active:bg-surface-3',
        focusRing,
        className,
      )}
      {...props}
    >
      {icon === undefined ? null : (
        <span
          aria-hidden="true"
          className={cn('[&_svg]:size-4', selected ? 'text-white' : 'text-fg-2')}
        >
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{children}</span>
      {value === undefined ? null : (
        <span className={cn('text-[13px]', selected ? 'text-white' : 'text-fg-2')}>{value}</span>
      )}
      {shortcut === undefined ? null : (
        <kbd className={cn('font-sans text-xs', selected ? 'text-white' : 'text-fg-3')}>
          {shortcut}
        </kbd>
      )}
      {trailing}
    </button>
  );
}
