import { getTranslations } from 'next-intl/server';
import {
  Clapperboard,
  Dices,
  FolderOpen,
  MonitorPlay,
  PlaySquare,
  type LucideIcon,
} from 'lucide-react';
import { JoinByCode } from '../../components/join-by-code';
import { PrimaryLink } from '../../components/primary-link';
import { Reveal } from '../../components/reveal';
import { RoomWindow } from '../../components/room-window';
import { SiteFooter, SiteHeader } from '../../components/site-chrome';

const SOURCES: {
  key: 'youtube' | 'streaming' | 'files' | 'screen' | 'games';
  icon: LucideIcon;
  wide: boolean;
}[] = [
  { key: 'youtube', icon: PlaySquare, wide: true },
  { key: 'streaming', icon: Clapperboard, wide: false },
  { key: 'files', icon: FolderOpen, wide: false },
  { key: 'screen', icon: MonitorPlay, wide: false },
  { key: 'games', icon: Dices, wide: false },
];
const STEPS = ['step1', 'step2', 'step3', 'step4'] as const;

export default async function LandingPage() {
  const [t, ts, tsync, tc] = await Promise.all([
    getTranslations('hero'),
    getTranslations('sources'),
    getTranslations('sync'),
    getTranslations('closing'),
  ]);

  return (
    <>
      <div className="wa-stage">
        <SiteHeader />
        <main id="main">
          <section className="mx-auto max-w-6xl px-5 pb-16 pt-12 sm:px-8 sm:pt-20">
            <h1 className="max-w-[15ch] text-[clamp(2.6rem,6.4vw,4.75rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-balance">
              {t('title')}
            </h1>
            <p className="mt-6 max-w-[56ch] text-[17px] leading-relaxed text-fg-2 text-pretty">
              {t('lead')}
            </p>
            <div className="mt-9 flex flex-col gap-3 sm:flex-row sm:items-start">
              <PrimaryLink href="/sign-in">{t('start')}</PrimaryLink>
              <JoinByCode />
            </div>
            <p className="mt-1 max-w-[60ch] text-[13px] text-fg-3">{t('note')}</p>
          </section>
          <div className="px-3 pb-24 sm:px-8">
            <RoomWindow />
          </div>
        </main>
      </div>

      <section aria-labelledby="sources" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal className="max-w-[40rem]">
          <h2
            id="sources"
            className="text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.025em] text-balance"
          >
            {ts('title')}
          </h2>
          <p className="mt-4 max-w-[52ch] leading-relaxed text-fg-2">{ts('lead')}</p>
        </Reveal>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SOURCES.map(({ key, icon: Icon, wide }, i) => (
            <Reveal
              as="li"
              key={key}
              index={i % 3}
              className={`wa-tile wa-card group relative overflow-hidden p-6 ${wide ? 'lg:col-span-2' : ''}`}
            >
              <span className="grid size-10 place-items-center rounded-[10px] bg-accent/15 text-accent transition-colors duration-300 group-hover:bg-accent-solid group-hover:text-white">
                <Icon aria-hidden className="size-5" />
              </span>
              <h3 className="mt-5 text-[17px] font-medium">{ts(`${key}Title`)}</h3>
              <p className="mt-2 max-w-[48ch] leading-relaxed text-fg-2">{ts(`${key}Body`)}</p>
            </Reveal>
          ))}
        </ul>
      </section>

      <section aria-labelledby="sync" className="mx-auto max-w-6xl px-5 pb-24 sm:px-8">
        <h2
          id="sync"
          className="max-w-[24ch] text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.025em]"
        >
          {tsync('title')}
        </h2>
        <ol className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {STEPS.map((key, i) => (
            <Reveal
              as="li"
              key={key}
              index={i}
              className="wa-tile wa-card relative overflow-hidden p-5"
            >
              <span className="text-sm font-semibold tabular-nums text-accent">{i + 1}</span>
              <p className="mt-3 leading-relaxed text-fg-2">{tsync(key)}</p>
            </Reveal>
          ))}
        </ol>
      </section>

      <section className="wa-stage">
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <Reveal className="flex flex-col items-start gap-6">
            <h2 className="max-w-[20ch] text-[clamp(1.9rem,4vw,3rem)] font-semibold leading-tight tracking-[-0.03em]">
              {tc('title')}
            </h2>
            <PrimaryLink href="/sign-in">{tc('start')}</PrimaryLink>
          </Reveal>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
