import { getTranslations } from 'next-intl/server';
import { JoinByCode } from '../../components/join-by-code';
import { PrimaryLink } from '../../components/primary-link';
import { RoomWindow } from '../../components/room-window';
import { SiteFooter, SiteHeader } from '../../components/site-chrome';

const SOURCES = ['youtube', 'streaming', 'files', 'screen', 'games'] as const;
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
        <div className="grid gap-12 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div>
            <h2
              id="sources"
              className="text-[clamp(1.75rem,3.2vw,2.5rem)] font-semibold leading-tight tracking-[-0.025em]"
            >
              {ts('title')}
            </h2>
            <p className="mt-4 max-w-[46ch] leading-relaxed text-fg-2">{ts('lead')}</p>
          </div>
          <dl className="divide-y divide-white/[0.07] border-y border-white/[0.07]">
            {SOURCES.map((key) => (
              <div
                key={key}
                className="grid gap-1 py-5 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-6"
              >
                <dt className="font-medium text-fg-1">{ts(`${key}Title`)}</dt>
                <dd className="leading-relaxed text-fg-2">{ts(`${key}Body`)}</dd>
              </div>
            ))}
          </dl>
        </div>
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
            <li key={key} className="wa-tile p-5">
              <span className="text-sm font-semibold tabular-nums text-accent">{i + 1}</span>
              <p className="mt-3 leading-relaxed text-fg-2">{tsync(key)}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="wa-stage">
        <div className="mx-auto flex max-w-6xl flex-col items-start gap-6 px-5 py-24 sm:px-8">
          <h2 className="max-w-[20ch] text-[clamp(1.9rem,4vw,3rem)] font-semibold leading-tight tracking-[-0.03em]">
            {tc('title')}
          </h2>
          <PrimaryLink href="/sign-in">{tc('start')}</PrimaryLink>
        </div>
      </section>

      <SiteFooter />
    </>
  );
}
