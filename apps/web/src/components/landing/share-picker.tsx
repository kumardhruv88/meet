import { Globe, MonitorPlay } from 'lucide-react';

const TABS = [
  { title: 'Movie night · streaming site', selected: true },
  { title: 'Recipes for popcorn', selected: false },
  { title: 'Inbox', selected: false },
] as const;

/**
 * A mock of the browser's "Choose what to share" dialog, showing the one
 * setting people miss: tab audio. The switch flips on when the card is
 * revealed (see .wa-picker in globals.css). Decorative only.
 */
export function SharePicker({
  labels,
}: {
  labels: { title: string; audio: string; share: string };
}) {
  return (
    <div
      aria-hidden
      className="wa-picker mx-auto w-full max-w-md rounded-[14px] border border-white/12 bg-[#1b1214]/95 p-5 shadow-[0_40px_80px_-30px_rgb(0_0_0/0.9)]"
    >
      <p className="text-[15px] font-medium text-fg-1">{labels.title}</p>
      <div className="mt-4 flex gap-2 text-[12px]">
        <span className="rounded-full bg-accent/15 px-3 py-1 text-accent">Chrome tab</span>
        <span className="rounded-full px-3 py-1 text-fg-3">Window</span>
        <span className="rounded-full px-3 py-1 text-fg-3">Entire screen</span>
      </div>
      <ul className="mt-4 space-y-1.5">
        {TABS.map((tab) => (
          <li
            key={tab.title}
            className={`flex items-center gap-3 rounded-[8px] px-3 py-2.5 text-[13px] ${
              tab.selected ? 'wa-picker-row bg-white/[0.08] text-fg-1' : 'text-fg-3'
            }`}
          >
            {tab.selected ? (
              <MonitorPlay className="size-4 text-accent" />
            ) : (
              <Globe className="size-4" />
            )}
            {tab.title}
          </li>
        ))}
      </ul>
      <div className="mt-5 flex items-center justify-between gap-4 border-t border-white/10 pt-4">
        <span className="flex items-center gap-2.5 text-[13px] text-fg-1">
          <span className="wa-picker-switch relative h-5 w-9 rounded-full bg-white/15">
            <span className="absolute left-0.5 top-0.5 size-4 rounded-full bg-white" />
          </span>
          {labels.audio}
        </span>
        <span className="rounded-[8px] bg-accent-solid px-4 py-1.5 text-[13px] font-medium text-white">
          {labels.share}
        </span>
      </div>
    </div>
  );
}
