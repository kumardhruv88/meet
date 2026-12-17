import type { ReactNode } from 'react';
import { SiteHeader } from './site-chrome';

/** Centered frosted panel over the crimson stage, shared by the sign-in flow. */
export function AuthShell({ children }: { children: ReactNode }) {
  return (
    <div className="wa-stage flex min-h-dvh flex-col">
      <SiteHeader />
      <main
        id="main"
        className="flex flex-1 items-start justify-center px-4 pb-20 pt-6 sm:items-center sm:pt-0"
      >
        <div className="wa-tile w-full max-w-[26rem] p-6 sm:p-8">{children}</div>
      </main>
    </div>
  );
}

export const fieldClass =
  'h-11 w-full min-w-0 rounded-[10px] border border-white/10 bg-white/[0.05] px-3.5 text-[15px] text-fg-1 placeholder:text-fg-3 focus-visible:border-accent/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/30 aria-[invalid=true]:border-accent';

export const primaryButtonClass =
  'inline-flex h-11 w-full items-center justify-center rounded-[10px] bg-accent-solid px-5 text-[15px] font-medium text-white transition-colors hover:bg-accent-solid-hover active:bg-accent-solid-press disabled:cursor-progress disabled:opacity-70 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white';

export const secondaryButtonClass =
  'inline-flex h-11 w-full items-center justify-center gap-2.5 rounded-[10px] border border-white/10 bg-white/[0.04] px-5 text-[15px] font-medium text-fg-1 transition-colors hover:border-white/20 hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';
