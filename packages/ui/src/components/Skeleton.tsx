import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.js';

/** Glass-toned loading placeholder; hidden from assistive technology. */
export function Skeleton({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        'animate-shimmer rounded-md bg-[linear-gradient(90deg,rgb(255_255_255/0.04),rgb(255_255_255/0.09),rgb(255_255_255/0.04))] bg-[length:200%_100%]',
        className,
      )}
      {...props}
    />
  );
}
