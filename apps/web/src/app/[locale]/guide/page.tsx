import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import {
  Clapperboard,
  Dices,
  FolderOpen,
  LifeBuoy,
  Lock,
  MessageSquare,
  MonitorUp,
  PlaySquare,
  Radio,
  Shield,
  UserPlus,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { PrimaryLink } from '../../../components/primary-link';
import { Reveal } from '../../../components/reveal';
import { SiteFooter, SiteHeader } from '../../../components/site-chrome';

export const metadata: Metadata = {
  title: 'Guide',
  description:
    'How to use WatchAlong: start a room, invite friends, watch YouTube in sync, share a tab with sound, play games and go live.',
};

interface Section {
  id: string;
  icon: LucideIcon;
  title: string;
  steps?: readonly ReactNode[];
  body?: readonly ReactNode[];
  tip?: ReactNode;
}

const B = ({ children }: { children: ReactNode }) => (
  <strong className="font-medium text-fg-1">{children}</strong>
);

const SECTIONS: readonly Section[] = [
  {
    id: 'sign-in',
    icon: UserPlus,
    title: 'Sign in',
    body: [
      <>
        Press <B>Sign in</B> and pick <B>Continue with Google</B>, or enter your email to get a
        one-time sign-in link. There is no password to remember.
      </>,
      <>
        <B>Continue as guest</B> is the quickest way to join a friend&apos;s room. Guests can join
        and chat, but only signed-in people can start rooms and share their screen.
      </>,
    ],
  },
  {
    id: 'start',
    icon: Users,
    title: 'Start a room and invite friends',
    steps: [
      <>
        Open <B>Home</B> and give your room a name, like &ldquo;Friday movie night&rdquo;.
      </>,
      <>
        Choose <B>Who can join</B>: <B>Anyone with the link</B>, <B>Ask to join</B> (you admit each
        person) or <B>Invite only</B>.
      </>,
      <>
        Press <B>Create room</B>, then <B>Copy invite link</B> and send it on WhatsApp or anywhere
        else. Friends can also type the room code, which looks like abc-defg-hij.
      </>,
      <>
        Before joining, check your camera, mic and speaker on the preview screen, then press{' '}
        <B>Join now</B>.
      </>,
    ],
  },
  {
    id: 'youtube',
    icon: PlaySquare,
    title: 'Watch YouTube or a video link together',
    steps: [
      <>
        In the room, press <B>Watch together</B> in the bottom bar.
      </>,
      <>
        Paste a YouTube link, or a direct video link ending in .mp4 or .m3u8, and press{' '}
        <B>Start for everyone</B>.
      </>,
      <>
        Everyone gets a 3-second countdown, then the video plays on every screen at the same moment.
        Play, pause and seek are shared, and <B>Up next</B> lets you queue the next video.
      </>,
    ],
    tip: 'This is the best quality option: each person streams the video directly, so nobody sees a blurry copy.',
  },
  {
    id: 'share',
    icon: MonitorUp,
    title: 'Share your screen or a tab, with sound',
    body: [
      'Use this for any website that cannot play inside WatchAlong. Everyone in the room sees the tab and hears its audio in stereo.',
    ],
    steps: [
      <>Open the movie or site in another tab of Chrome or Edge on your computer.</>,
      <>
        Back in the room, press <B>Share screen</B> and choose <B>A movie or video</B>. Pick{' '}
        <B>My screen or a document</B> instead for slides or text.
      </>,
      <>
        In the browser&apos;s picker, open the <B>Chrome tab</B> list, select your movie tab and
        switch on <B>Also share tab audio</B>. Without it, nobody hears the movie.
      </>,
      <>
        Press <B>Share</B>. Play the movie in that tab; everyone sees it on the big stage. Press{' '}
        <B>Stop sharing</B> when you are done.
      </>,
    ],
    tip: 'Wear headphones while sharing, so your microphone does not pick up the movie a second time.',
  },
  {
    id: 'streaming',
    icon: Clapperboard,
    title: 'Netflix, Prime Video and Disney+ Hotstar',
    body: [
      'These services block screen sharing, so a shared tab shows a black screen. Instead, everyone plays the title on their own account, and the WatchAlong browser extension keeps all the players in sync.',
      'The extension is coming soon to the Chrome and Edge stores. Until then, use Watch together for YouTube and links, and Share screen for other sites.',
    ],
  },
  {
    id: 'files',
    icon: FolderOpen,
    title: 'Play a video file from your computer',
    steps: [
      <>
        Press <B>Share screen</B> and choose <B>Play a video file</B>.
      </>,
      <>
        Pick an MP4 or WebM file. It streams from your computer to the room; nothing is uploaded.
      </>,
      <>
        Use <B>Add subtitles</B> for an .srt or .vtt file, and <B>Subtitle timing</B> if they are
        early or late.
      </>,
    ],
  },
  {
    id: 'chat',
    icon: MessageSquare,
    title: 'Chat and react',
    body: [
      <>
        Open <B>Chat</B> to send messages, GIFs, images and polls. Reply to or react to any message,
        and use <B>Mark as spoiler</B> to hide plot twists until someone taps them.
      </>,
      'Send emoji reactions over the video while it plays; they float up on everyone\u2019s screen.',
    ],
  },
  {
    id: 'games',
    icon: Dices,
    title: 'Play games',
    steps: [
      <>
        Press <B>Games</B> and pick Ludo, Colour Clash, Teen Patti or Rummy.
      </>,
      <>
        Press <B>Open a table</B>. Others press <B>Take a seat</B>; use <B>Add bot</B> to fill empty
        seats.
      </>,
      <>
        Press <B>Start game</B>. The call and the video keep running while you play.
      </>,
    ],
  },
  {
    id: 'live',
    icon: Radio,
    title: 'Go live',
    body: [
      <>
        Press <B>Go Live</B> to stream your game or the room to viewers in WatchAlong. Add your
        Twitch, YouTube or Kick stream keys to multistream to all of them at once. Stream keys are
        stored encrypted.
      </>,
      <>
        For games, choose <B>Share screen</B> &rarr; <B>A game (Go Live)</B> for 60 fps with game
        audio.
      </>,
    ],
  },
  {
    id: 'host',
    icon: Shield,
    title: 'Hosting tools',
    body: [
      <>
        Open <B>People</B> to <B>Admit</B> or <B>Deny</B> people waiting to join, <B>Mute</B> or{' '}
        <B>Remove from room</B>, or <B>Mute everyone</B>.
      </>,
      <>
        In chat, hosts can turn on <B>Slow mode</B>, <B>Hide swear words</B>, mute someone for a few
        minutes, and review reports.
      </>,
    ],
  },
  {
    id: 'private',
    icon: Lock,
    title: 'Private, encrypted rooms',
    body: [
      <>
        Press <B>Encrypt</B> to restart the call end-to-end encrypted. The key lives only in the new
        link, so share that link: people without it cannot see or hear the call, and neither can our
        servers.
      </>,
    ],
  },
];

const HELP: readonly { q: string; a: string }[] = [
  {
    q: 'Friends can see my shared tab but can\u2019t hear it',
    a: 'Share again and switch on \u201cAlso share tab audio\u201d in the picker. Sound only works when you share a browser tab in Chrome or Edge, or your entire screen on Windows.',
  },
  {
    q: 'Friends see a black screen',
    a: 'The site blocks sharing (Netflix, Prime Video and Disney+ do). Use the extension instead. For other sites, try turning off hardware acceleration in your browser settings.',
  },
  {
    q: 'There\u2019s an echo',
    a: 'Someone\u2019s microphone is picking up their speakers. Wear headphones, or mute your mic while the movie plays.',
  },
  {
    q: 'The first load is slow',
    a: 'If nobody has used WatchAlong for a while, the server takes up to a minute to wake up. After that it is fast.',
  },
  {
    q: 'My camera or mic doesn\u2019t work',
    a: 'Click the lock icon in the address bar, allow camera and microphone, then reload. Close other apps that might be using them.',
  },
  {
    q: 'I can\u2019t create a room',
    a: 'Guests can only join rooms. Sign in with Google or an email link to start your own.',
  },
];

export default function GuidePage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <div className="wa-stage">
        <SiteHeader />
        <header className="mx-auto w-full max-w-6xl px-5 pb-16 pt-10 sm:px-8 sm:pt-16">
          <h1 className="max-w-[16ch] text-[clamp(2.4rem,5.5vw,4rem)] font-semibold leading-[1.04] tracking-[-0.035em] text-balance">
            How to use WatchAlong
          </h1>
          <p className="mt-5 max-w-[58ch] text-[17px] leading-relaxed text-fg-2">
            Everything you need for a movie night: starting a room, watching in sync, sharing a tab
            with sound, games and going live. It takes about two minutes to read.
          </p>
        </header>
      </div>

      <main id="main" lang="en" className="mx-auto w-full max-w-6xl flex-1 px-5 pb-24 sm:px-8">
        <div className="grid gap-12 lg:grid-cols-[220px_1fr]">
          <nav aria-label="Guide sections" className="hidden lg:block">
            <ol className="sticky top-8 space-y-1 border-l border-white/10 pt-10">
              {SECTIONS.map((s) => (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    className="-ml-px block border-l border-transparent py-1.5 pl-4 text-sm text-fg-3 transition-colors hover:border-accent hover:text-fg-1"
                  >
                    {s.title}
                  </a>
                </li>
              ))}
              <li>
                <a
                  href="#help"
                  className="-ml-px block border-l border-transparent py-1.5 pl-4 text-sm text-fg-3 transition-colors hover:border-accent hover:text-fg-1"
                >
                  Fixing common problems
                </a>
              </li>
            </ol>
          </nav>

          <div className="min-w-0 pt-10">
            {SECTIONS.map(({ id, icon: Icon, title, steps, body, tip }) => (
              <Reveal key={id}>
                <section
                  id={id}
                  className="scroll-mt-8 border-b border-white/[0.07] py-12 first:pt-0"
                >
                  <div className="flex items-center gap-3">
                    <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-accent/15 text-accent">
                      <Icon aria-hidden className="size-5" />
                    </span>
                    <h2 className="text-2xl font-semibold tracking-[-0.02em]">{title}</h2>
                  </div>
                  {body?.map((p, i) => (
                    <p key={i} className="mt-4 max-w-[64ch] leading-relaxed text-fg-2">
                      {p}
                    </p>
                  ))}
                  {steps ? (
                    <ol className="mt-5 max-w-[64ch] space-y-3">
                      {steps.map((step, i) => (
                        <li key={i} className="flex gap-4">
                          <span className="grid size-7 shrink-0 place-items-center rounded-full border border-accent/40 bg-accent/10 text-sm font-semibold tabular-nums text-accent">
                            {i + 1}
                          </span>
                          <p className="pt-0.5 leading-relaxed text-fg-2">{step}</p>
                        </li>
                      ))}
                    </ol>
                  ) : null}
                  {tip ? (
                    <p className="mt-5 max-w-[64ch] rounded-[10px] border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-sm leading-relaxed text-fg-2">
                      <B>Tip:</B> {tip}
                    </p>
                  ) : null}
                </section>
              </Reveal>
            ))}

            <Reveal>
              <section id="help" className="mt-12 scroll-mt-8">
                <div className="flex items-center gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-accent/15 text-accent">
                    <LifeBuoy aria-hidden className="size-5" />
                  </span>
                  <h2 className="text-2xl font-semibold tracking-[-0.02em]">
                    Fixing common problems
                  </h2>
                </div>
                <div className="mt-6 max-w-[64ch] divide-y divide-white/[0.07] rounded-[12px] border border-white/[0.08]">
                  {HELP.map(({ q, a }) => (
                    <details key={q} className="group px-5 py-4">
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-medium text-fg-1 [&::-webkit-details-marker]:hidden">
                        {q}
                        <span
                          aria-hidden
                          className="text-xl leading-none text-fg-3 transition-transform group-open:rotate-45"
                        >
                          +
                        </span>
                      </summary>
                      <p className="mt-3 leading-relaxed text-fg-2">{a}</p>
                    </details>
                  ))}
                </div>
              </section>
            </Reveal>

            <div className="mt-16">
              <PrimaryLink href="/sign-in">Start a room</PrimaryLink>
            </div>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
