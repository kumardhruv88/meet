import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn, focusRing } from '../lib/cn.js';
import { Spinner } from './Spinner.js';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const base =
  'inline-flex select-none items-center justify-center gap-2 whitespace-nowrap rounded-md font-medium transition-colors duration-[120ms] ease-out-soft disabled:pointer-events-none disabled:opacity-50';

const variants: Record<ButtonVariant, string> = {
  primary:
    'bg-accent-solid text-white shadow-accent hover:bg-accent-solid-hover active:bg-accent-solid-press',
  secondary: 'wa-glass text-fg-1 hover:bg-surface-2 active:bg-surface-3',
  ghost: 'text-fg-2 hover:bg-surface-2 hover:text-fg-1 active:bg-surface-3',
  danger:
    'border border-accent/40 bg-transparent text-accent hover:bg-accent-soft active:bg-accent-soft',
};

const sizes: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-[13px]',
  md: 'h-11 px-4 text-sm',
  lg: 'h-14 px-6 text-[15px]',
};

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** Shows a spinner, sets aria-busy and blocks clicks. */
  loading?: boolean;
  /** Icon rendered before the label. */
  icon?: ReactNode;
  /** Render the child element (e.g. a link) with button styling. */
  asChild?: boolean;
}

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  icon,
  asChild = false,
  disabled,
  className,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(base, variants[variant], sizes[size], focusRing, className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button
      type={type ?? 'button'}
      className={classes}
      disabled={disabled === true || loading}
      aria-busy={loading || undefined}
      {...props}
    >
      {loading ? <Spinner /> : icon}
      {children}
    </button>
  );
}
