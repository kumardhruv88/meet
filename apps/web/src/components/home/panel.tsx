import type { ReactNode } from 'react';

/** Frosted panel with a heading row, the building block of the dashboard. */
export function Panel({
  title,
  titleId,
  action,
  children,
  className = '',
}: {
  title: string;
  titleId: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={titleId} className={`wa-tile p-5 sm:p-6 ${className}`}>
      <div className="flex min-h-8 items-center justify-between gap-3">
        <h2 id={titleId} className="text-[17px] font-medium tracking-[-0.01em]">
          {title}
        </h2>
        {action}
      </div>
      <div className="mt-4">{children}</div>
    </section>
  );
}

export function Avatar({ name, url }: { name: string; url: string | null }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
  if (url !== null) {
    return (
      <img
        src={url}
        alt=""
        width={32}
        height={32}
        className="size-8 shrink-0 rounded-full object-cover"
      />
    );
  }
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-full bg-accent/20 text-[13px] font-semibold text-accent"
    >
      {initials || '?'}
    </span>
  );
}

export function RetryRow({
  message,
  retry,
  onRetry,
}: {
  message: string;
  retry: string;
  onRetry: () => void;
}) {
  return (
    <p role="alert" className="flex flex-wrap items-center gap-3 text-sm text-fg-2">
      {message}
      <button
        type="button"
        onClick={onRetry}
        className="font-medium text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
      >
        {retry}
      </button>
    </p>
  );
}
