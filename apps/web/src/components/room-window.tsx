import { MonitorUp, Pause, Play, Plus, SkipForward, Smile, Tv, Volume2 } from 'lucide-react';
import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { SyncClock, SyncProgress } from './sync-clock';

/** Film time the demo starts at, and the film's length (for the scrubber). */
const START = 1 * 3600 + 12 * 60 + 8;
const DURATION = 2 * 3600 + 26 * 60;

const viewers = [
  { name: 'Priya', initials: 'PS', host: true },
  { name: 'Arjun', initials: 'AM' },
  { name: 'Sara', initials: 'SK' },
  { name: 'Kabir', initials: 'KR' },
] as const;

function Heading({ children, action = false }: { children: ReactNode; action?: boolean }) {
  return (
    <div className="mb-2.5 flex items-center justify-between">
      <h3 className="text-[13px] font-medium text-fg-1">{children}</h3>
      {action ? <Plus className="size-3.5 text-fg-3" /> : null}
    </div>
  );
}

function Fader({ label, value, icon }: { label: string; value: number; icon: ReactNode }) {
  return (
    <div className="wa-tile px-3 py-2.5">
      <div className="mb-2 flex items-center justify-between text-[11px] text-fg-1">
        {label}
        <span className="text-fg-2">{icon}</span>
      </div>
      <div className="h-1 rounded-full bg-white/15">
        <div
          className="relative h-full rounded-full bg-accent"
          style={{ width: `${String(value)}%` }}
        >
          <span className="absolute -right-1.5 -top-1 size-3 rounded-full border-2 border-white bg-accent" />
        </div>
      </div>
    </div>
  );
}

function Switch({ label, on, icon }: { label: string; on: boolean; icon: ReactNode }) {
  return (
    <div className="wa-tile flex items-center gap-2 px-3 py-2 text-[11px] text-fg-1">
      <span className="text-fg-2">{icon}</span>
      <span className="flex-1">{label}</span>
      <span
        className={`flex h-4 w-7 items-center rounded-full p-0.5 ${on ? 'justify-end bg-accent' : 'bg-white/15'}`}
      >
        <span className="size-3 rounded-full bg-white" />
      </span>
    </div>
  );
}

/**
 * Static illustration of a room in the reference's style: one frosted app
 * window over the stage lights. Only the clocks are interactive (they tick
 * together); everything else is server-rendered markup with no JavaScript.
 */
export async function RoomWindow() {
  const t = await getTranslations('demo');
  return (
    <figure
      role="img"
      aria-label={t('label')}
      className="relative mx-auto w-full max-w-[1120px] select-none overflow-hidden rounded-2xl border border-white/10 bg-[rgb(14_7_8/0.82)] shadow-[0_40px_120px_-20px_rgb(0_0_0/0.9),0_0_0_1px_rgb(255_69_69/0.06)] backdrop-blur-xl"
    >
      {/* Title bar */}
      <div className="flex h-9 items-center border-b border-white/[0.06] px-3.5 text-[12px]">
        <div className="flex gap-1.5">
          <span className="size-2.5 rounded-full bg-white/25" />
          <span className="size-2.5 rounded-full bg-white/25" />
          <span className="size-2.5 rounded-full bg-white/25" />
        </div>
        <p className="flex-1 text-center font-medium text-fg-1">{t('windowTitle')}</p>
        <span className="flex items-center gap-1.5 rounded-full bg-accent-solid px-2 py-0.5 text-[11px] font-medium text-white tabular-nums">
          <span className="size-1.5 rounded-full bg-white" />
          <SyncClock start={START} />
        </span>
      </div>

      <div className="grid gap-3 p-3 md:grid-cols-[200px_1fr] lg:grid-cols-[200px_1fr_220px]">
        {/* Who's watching */}
        <aside className="hidden md:block">
          <Heading action>{t('watching')}</Heading>
          <ul className="space-y-1.5">
            {viewers.map((v, i) => (
              <li
                key={v.name}
                className={
                  i === 0
                    ? 'flex items-center gap-2 rounded-[10px] bg-accent px-2.5 py-2 text-[12px] text-white shadow-[0_8px_24px_-8px_rgb(255_69_69/0.7)]'
                    : 'wa-tile flex items-center gap-2 px-2.5 py-2 text-[12px] text-fg-1'
                }
              >
                <span
                  className={`grid size-6 place-items-center rounded-full text-[10px] font-semibold ${i === 0 ? 'bg-white/25' : 'bg-white/10 text-fg-2'}`}
                >
                  {v.initials}
                </span>
                <span className="flex-1 truncate">
                  {i === 0 ? `${v.name} (${t('you')})` : v.name}
                </span>
                <SyncClock
                  start={START}
                  className={`text-[10px] tabular-nums ${i === 0 ? 'text-white/85' : 'text-fg-3'}`}
                />
              </li>
            ))}
          </ul>
        </aside>

        {/* The shared screen */}
        <div className="flex flex-col gap-3">
          <div className="relative aspect-video overflow-hidden rounded-xl border border-white/[0.06] bg-[#120507]">
            {/* A wide desert-at-dusk frame, drawn with gradients */}
            <div className="absolute inset-0 bg-[radial-gradient(70%_60%_at_62%_58%,#ff6a3d_0%,#c0182a_28%,#3a0710_62%,#0d0305_100%)]" />
            <div className="absolute left-[58%] top-[44%] size-[12%] rounded-full bg-[#ffd2a8] opacity-90 blur-[1px]" />
            <div className="absolute inset-x-0 bottom-0 h-[42%] bg-[#0b0304] [clip-path:polygon(0_45%,14%_30%,27%_48%,41%_22%,55%_40%,68%_18%,82%_42%,100%_28%,100%_100%,0_100%)]" />
            <div className="absolute inset-x-0 bottom-0 h-[24%] bg-black [clip-path:polygon(0_40%,20%_55%,38%_35%,60%_60%,78%_42%,100%_58%,100%_100%,0_100%)]" />
            <div className="absolute inset-x-0 top-0 h-[7%] bg-black" />
            <div className="absolute inset-x-0 bottom-0 h-[7%] bg-black" />
            <span className="absolute left-3 top-[10%] flex items-center gap-1 rounded-full bg-accent-solid px-2 py-0.5 text-[10px] font-medium text-white">
              <span className="size-1.5 rounded-full bg-white" />
              {t('inSync')}
            </span>
            <div className="absolute inset-x-4 bottom-[11%] flex items-center gap-3 text-[10px] text-white/85">
              <Play className="size-3.5 fill-current" />
              <SyncProgress start={START} duration={DURATION} />
              <SyncClock start={START} className="tabular-nums" />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <section>
              <Heading>{t('controls')}</Heading>
              <div className="flex flex-col items-center gap-1.5 rounded-[12px] bg-accent py-3 text-[12px] font-medium text-white shadow-[0_10px_30px_-10px_rgb(255_69_69/0.8)]">
                <Pause className="size-4 fill-current" />
                {t('pauseAll')}
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2 text-[11px] text-fg-1">
                <div className="wa-tile flex flex-col items-center gap-1 py-2">
                  <Smile className="size-3.5 text-fg-2" />
                  {t('reactions')}
                </div>
                <div className="wa-tile flex flex-col items-center gap-1 py-2">
                  <SkipForward className="size-3.5 text-fg-2" />
                  {t('skipIntro')}
                </div>
              </div>
            </section>
            <section className="space-y-2">
              <Heading>{t('mixer')}</Heading>
              <Fader label={t('movie')} value={82} icon={<Volume2 className="size-3" />} />
              <Fader label={t('voices')} value={46} icon={<Volume2 className="size-3" />} />
            </section>
            <section className="space-y-2">
              <Heading action>{t('sources')}</Heading>
              <Switch label="YouTube" on icon={<Play className="size-3" />} />
              <Switch label="Netflix" on icon={<Tv className="size-3" />} />
              <Switch label={t('screenShare')} on={false} icon={<MonitorUp className="size-3" />} />
            </section>
          </div>
        </div>

        {/* Chat */}
        <aside className="hidden lg:block">
          <Heading>{t('chat')}</Heading>
          <ul className="space-y-3 text-[11.5px] leading-snug">
            <li>
              <span className="font-medium text-[#ff8a8a]">Arjun</span>{' '}
              <span className="text-fg-2">{t('msg1')}</span>
            </li>
            <li>
              <span className="font-medium text-[#a7c4ff]">Sara</span>{' '}
              <span className="text-fg-2">{t('msg2')}</span>
            </li>
            <li>
              <span className="font-medium text-[#ffd08a]">Kabir</span>{' '}
              <span className="text-fg-2">{t('msg3')}</span>
            </li>
          </ul>
        </aside>
      </div>
    </figure>
  );
}
