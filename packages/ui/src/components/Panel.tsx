import { useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn.js';

export interface PanelProps extends Omit<ComponentProps<'section'>, 'title'> {
  title?: ReactNode;
  /** Trailing control in the title row (e.g. an IconButton "+"). */
  action?: ReactNode;
  /** Red-tinted glass for panels that sit over the crimson glow. */
  tinted?: boolean;
}

/** Frosted-glass container with an optional titled header (docs/16 §5). */
export function Panel({
  title,
  action,
  tinted = false,
  className,
  children,
  ...props
}: PanelProps) {
  const titleId = useId();
  return (
    <section
      aria-labelledby={title === undefined ? undefined : titleId}
      className={cn('wa-glass rounded-lg p-4', tinted && 'bg-surface-tint', className)}
      {...props}
    >
      {title === undefined && action === undefined ? null : (
        <header className="mb-3 flex items-center justify-between gap-2">
          {title === undefined ? (
            <span />
          ) : (
            <h2
              id={titleId}
              className="text-[17px] font-semibold leading-6 tracking-[-0.005em] text-fg-1"
            >
              {title}
            </h2>
          )}
          {action}
        </header>
      )}
      {children}
    </section>
  );
}
