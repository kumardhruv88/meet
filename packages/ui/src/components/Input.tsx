import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface InputProps extends Omit<ComponentProps<'input'>, 'id'> {
  label: ReactNode;
  hideLabel?: boolean;
  /** Helper text below the field. */
  hint?: ReactNode;
  /** Error message; marks the field invalid and is announced. */
  error?: ReactNode;
  /** Element shown inside the field before the text (e.g. a search icon). */
  leading?: ReactNode;
  id?: string;
}

export function Input({
  label,
  hideLabel = false,
  hint,
  error,
  leading,
  id,
  className,
  ...props
}: InputProps) {
  const autoId = useId();
  const inputId = id ?? autoId;
  const hintId = `${inputId}-hint`;
  const errorId = `${inputId}-error`;
  const describedBy =
    [error === undefined ? null : errorId, hint === undefined ? null : hintId]
      .filter(Boolean)
      .join(' ') || undefined;

  return (
    <div className={cn('flex flex-col gap-1.5', className)}>
      <label
        htmlFor={inputId}
        className={cn('text-[13px] font-medium text-fg-2', hideLabel && 'sr-only')}
      >
        {label}
      </label>
      <div
        className={cn(
          'flex h-11 items-center gap-2 rounded-sm border bg-surface-2 px-3 transition-colors focus-within:ring-3 focus-within:ring-accent-soft',
          error === undefined
            ? 'border-line-strong focus-within:border-accent'
            : 'border-accent focus-within:border-accent',
        )}
      >
        {leading === undefined ? null : (
          <span aria-hidden="true" className="text-fg-3 [&_svg]:size-4">
            {leading}
          </span>
        )}
        <input
          id={inputId}
          aria-invalid={error === undefined ? undefined : true}
          aria-describedby={describedBy}
          className="h-full min-w-0 flex-1 bg-transparent text-[15px] text-fg-1 outline-none placeholder:text-fg-3 disabled:cursor-not-allowed disabled:opacity-50"
          {...props}
        />
      </div>
      {error === undefined ? null : (
        <p id={errorId} role="alert" className="text-xs text-accent">
          {error}
        </p>
      )}
      {hint === undefined ? null : (
        <p id={hintId} className="text-xs text-fg-3">
          {hint}
        </p>
      )}
    </div>
  );
}
