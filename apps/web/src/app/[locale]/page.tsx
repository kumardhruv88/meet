import { getTranslations } from 'next-intl/server';
import { BookOpen } from 'lucide-react';
import { Link } from '../../i18n/navigation';
import { JoinByCode } from '../../components/join-by-code';
import { SOURCE_ART, SyncArt, type SourceKey } from '../../components/landing/landing-art';
import { HeroScene } from '../../components/landing/hero-scene';
import { SharePicker } from '../../components/landing/share-picker';
import { PrimaryLink } from '../../components/primary-link';
import { Reveal } from '../../components/reveal';
import { RoomWindow } from '../../components/room-window';
import { SiteFooter, SiteHeader } from '../../components/site-chrome';

const SOURCES: readonly SourceKey[] = ['youtube', 'screen', 'streaming', 'files', 'games', 'live'];
const STEPS = ['step1', 'step2', 'step3', 'step4'] as const;
const SHARE_STEPS = ['step1', 'step2', 'step3'] as const;

const h2 =
  'text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.025em] text-balance';
const secondaryLink =
  'inline-flex h-11 items-center justify-center gap-2 rounded-[10px] border border-white/12 bg-white/[0.06] px-5 text-[15px] font-medium text-fg-1 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent';

export default async function LandingPage() {
  const [t, ts, tsh, tsync, tc] = await Promise.all([
    getTranslations('hero'),
    getTranslations('sources'),
    getTranslations('share'),
    getTranslations('sync'),
    getTranslations('closing'),
  ]);

  return (
    <>
      <div className="wa-stage">
        <SiteHeader />
        <main id="main">
          <section className="mx-auto grid max-w-6xl gap-10 px-5 pb-16 pt-12 sm:px-8 sm:pt-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:items-center">
            <div>
              <h1 className="max-w-[15ch] text-[clamp(2.6rem,6.4vw,4.75rem)] font-semibold leading-[1.02] tracking-[-0.035em] text-balance lg:text-[clamp(2.6rem,4.7vw,4.4rem)]">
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
              <Link
                href="/guide"
                className="mt-4 inline-flex items-center gap-2 text-sm font-medium text-fg-1 underline decoration-white/25 underline-offset-4 hover:decoration-accent"
              >
                <BookOpen aria-hidden className="size-4 text-accent" />
                {t('guideLink')}
              </Link>
            </div>
            <div className="mx-auto hidden w-full max-w-[520px] lg:block">
              <HeroScene />
            </div>
          </section>
          <div className="px-3 pb-24 sm:px-8">
            <RoomWindow />
          </div>
        </main>
      </div>

      <section aria-labelledby="sources" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal className="max-w-[40rem]">
          <h2 id="sources" className={h2}>
            {ts('title')}
          </h2>
          <p className="mt-4 max-w-[52ch] leading-relaxed text-fg-2">{ts('lead')}</p>
        </Reveal>
        <ul className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {SOURCES.map((key, i) => {
            const Art = SOURCE_ART[key];
            return (
              <Reveal
                as="li"
                key={key}
                index={i}
                variant="tilt"
                className="wa-tile wa-card relative flex flex-col overflow-hidden p-4"
              >
                <Art />
                <h3 className="mt-5 px-1 text-[17px] font-medium">{ts(`${key}Title`)}</h3>
                <p className="mt-2 px-1 pb-1 leading-relaxed text-fg-2">{ts(`${key}Body`)}</p>
              </Reveal>
            );
          })}
        </ul>
      </section>

      <section aria-labelledby="share" className="wa-stage">
        <div className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-24 sm:px-8 lg:grid-cols-[1fr_1.05fr]">
          <div>
            <Reveal>
              <h2 id="share" className={`${h2} max-w-[18ch]`}>
                {tsh('title')}
              </h2>
              <p className="mt-4 max-w-[54ch] leading-relaxed text-fg-2">{tsh('lead')}</p>
            </Reveal>
            <ol className="mt-8 space-y-3">
              {SHARE_STEPS.map((key, i) => (
                <Reveal
                  as="li"
                  key={key}
                  index={i + 1}
                  className="flex items-start gap-4 rounded-[12px] border border-white/[0.07] bg-black/30 p-4"
                >
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-accent-solid text-sm font-semibold tabular-nums text-white">
                    {i + 1}
                  </span>
                  <p className="pt-0.5 leading-relaxed text-fg-1">{tsh(key)}</p>
                </Reveal>
              ))}
            </ol>
            <p className="mt-5 max-w-[56ch] text-sm leading-relaxed text-fg-3">{tsh('note')}</p>
          </div>
          <Reveal variant="tilt" index={1}>
            <SharePicker
              labels={{
                title: tsh('pickerTitle'),
                audio: tsh('pickerAudio'),
                share: tsh('pickerShare'),
              }}
            />
          </Reveal>
        </div>
      </section>

      <section aria-labelledby="sync" className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
        <Reveal>
          <h2 id="sync" className={`${h2} max-w-[24ch]`}>
            {tsync('title')}
          </h2>
        </Reveal>
        <Reveal className="relative mt-10">
          <div
            aria-hidden
            className="wa-timeline absolute left-0 right-0 top-0 hidden h-px bg-gradient-to-r from-accent via-accent/50 to-transparent lg:block"
          />
          <ol className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:pt-6">
            {STEPS.map((key, i) => (
              <Reveal
                as="li"
                key={key}
                index={i + 1}
                variant="tilt"
                className="wa-tile wa-card relative flex flex-col overflow-hidden p-4"
              >
                <SyncArt step={i} />
                <span className="mt-4 px-1 text-sm font-semibold tabular-nums text-accent">
                  {i + 1}
                </span>
                <p className="mt-1.5 px-1 pb-1 leading-relaxed text-fg-2">{tsync(key)}</p>
              </Reveal>
            ))}
          </ol>
        </Reveal>
      </section>

      <section className="wa-stage">
        <div className="mx-auto max-w-6xl px-5 py-24 sm:px-8">
          <Reveal className="flex flex-col items-start gap-6">
            <h2 className="max-w-[20ch] text-[clamp(1.9rem,4vw,3rem)] font-semibold leading-tight tracking-[-0.03em]">
              {tc('title')}
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <PrimaryLink href="/sign-in">{tc('start')}</PrimaryLink>
              <Link href="/guide" className={secondaryLink}>
                <BookOpen aria-hidden className="size-4" />
                {tc('guide')}
              </Link>
            </div>
          </Reveal>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
