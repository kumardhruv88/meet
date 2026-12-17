import type { ComponentProps } from 'react';
import { cn, focusRing } from '../lib/cn.js';

export interface ChipProps extends Omit<ComponentProps<'button'>, 'onChange'> {
  selected?: boolean;
  onSelectedChange?: (selected: boolean) => void;
}

/** Toggleable filter chip (genres, "Under 2h", platform filters). */
export function Chip({
  selected = false,
  onSelectedChange,
  onClick,
  className,
  type,
  ...props
}: ChipProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-pressed={selected}
      onClick={(event) => {
        onClick?.(event);
        if (!event.defaultPrevented) onSelectedChange?.(!selected);
      }}
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-sm px-2.5 text-[13px] font-medium transition-colors duration-[120ms]',
        selected
          ? 'border border-line-strong bg-surface-3 text-fg-1'
          : 'border border-transparent bg-surface-2 text-fg-2 hover:text-fg-1',
        focusRing,
        className,
      )}
      {...props}
    />
  );
}
