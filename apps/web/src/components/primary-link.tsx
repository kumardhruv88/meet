import type { ComponentProps } from 'react';
import { Link } from '../i18n/navigation';

/** The coral call-to-action from the reference, as a locale-aware link. */
export function PrimaryLink({ className = '', ...props }: ComponentProps<typeof Link>) {
  return (
    <Link
      {...props}
      className={`inline-flex h-11 items-center justify-center rounded-[10px] bg-accent-solid px-5 text-[15px] font-medium text-white shadow-[0_10px_30px_-10px_rgb(255_69_69/0.8)] transition-colors hover:bg-accent-solid-hover active:bg-accent-solid-press focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${className}`}
    />
  );
}
