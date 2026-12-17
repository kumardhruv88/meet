'use client';

import { CalendarClock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { Link } from '../../i18n/navigation';
import type { Party } from '../../lib/parties';
import { useResource } from '../../lib/use-resource';
import { PartyCard } from './party-card';
import { useNow } from './parties-view';

/** The dashboard's next three parties. */
export function UpcomingParties() {
  const t = useTranslations('parties');
  const parties = useResource<{ parties: Party[] }>('/v1/parties');
  const now = useNow();
  const list = (parties.data?.parties ?? []).slice(0, 3);
  if (parties.status !== 'ready' || list.length === 0)
    return (
      <div className="flex gap-3 text-sm leading-relaxed text-fg-2">
        <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-3" />
        <p>
          {t('dashboardEmpty')}{' '}
          <Link href="/parties" className="text-accent hover:underline">
            {t('planOne')}
          </Link>
        </p>
      </div>
    );
  return (
    <div className="grid gap-3">
      {list.map((p) => (
        <PartyCard key={p.id} party={p} now={now} compact onChanged={parties.reload} />
      ))}
      <Link href="/parties" className="text-[13px] text-accent hover:underline">
        {t('seeAll')}
      </Link>
    </div>
  );
}
