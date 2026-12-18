'use client';

import { BookOpen, Bookmark, CalendarClock, Compass, LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '../../i18n/navigation';
import { useSession } from '../../lib/session';
import { Wordmark } from '../site-chrome';
import { Avatar } from './panel';

/** Header for signed-in pages: wordmark home link and the account chip. */
export function AppHeader() {
  const t = useTranslations('home');
  const tn = useTranslations('nav');
  const { state, signOut } = useSession();
  const router = useRouter();

  return (
    <header className="relative z-10 mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-5 sm:px-8">
      <Link
        href="/home"
        aria-label={tn('home')}
        className="rounded-[8px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
      >
        <Wordmark />
      </Link>
      {state.status === 'signedIn' ? (
        <div className="flex items-center gap-2">
          <Link
            href="/discover"
            className="mr-1 flex h-9 items-center gap-2 rounded-full px-3 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Compass aria-hidden className="size-4" />
            <span className="hidden sm:inline">{tn('discover')}</span>
          </Link>
          <Link
            href="/lists"
            className="mr-1 flex h-9 items-center gap-2 rounded-full px-3 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <Bookmark aria-hidden className="size-4" />
            <span className="hidden sm:inline">{tn('lists')}</span>
          </Link>
          <Link
            href="/parties"
            className="mr-1 flex h-9 items-center gap-2 rounded-full px-3 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <CalendarClock aria-hidden className="size-4" />
            <span className="hidden sm:inline">{tn('parties')}</span>
          </Link>
          <Link
            href="/guide"
            className="mr-1 flex h-9 items-center gap-2 rounded-full px-3 text-sm text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <BookOpen aria-hidden className="size-4" />
            <span className="hidden sm:inline">{tn('guide')}</span>
          </Link>
          <span
            className="flex items-center gap-2.5"
            title={t('signedInAs', { name: state.user.displayName })}
          >
            <Avatar name={state.user.displayName} url={state.user.avatarUrl} />
            <span className="hidden max-w-[14ch] truncate text-sm font-medium sm:inline">
              {state.user.displayName}
            </span>
          </span>
          <button
            type="button"
            onClick={() => {
              void signOut().then(() => {
                router.replace('/');
              });
            }}
            aria-label={t('signOut')}
            className="grid size-9 place-items-center rounded-[8px] text-fg-2 transition-colors hover:bg-white/10 hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            <LogOut aria-hidden className="size-4" />
          </button>
        </div>
      ) : null}
    </header>
  );
}
