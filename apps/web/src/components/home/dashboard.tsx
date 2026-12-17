'use client';

import { CalendarClock } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';
import { useSession } from '../../lib/session';
import { useResource } from '../../lib/use-resource';
import { JoinByCode } from '../join-by-code';
import { CreateRoom } from './create-room';
import { FriendsPanel } from './friends-panel';
import { Panel } from './panel';
import { RoomsList } from './rooms-list';
import type { RoomSummary } from './types';

export function Dashboard() {
  const t = useTranslations('home');
  const { state } = useSession();
  const rooms = useResource<RoomSummary[]>('/v1/rooms');
  const [created, setCreated] = useState<string | null>(null);
  if (state.status !== 'signedIn') return null;
  const { user } = state;

  return (
    <>
      <h1 className="text-[clamp(1.9rem,3.6vw,2.75rem)] font-semibold leading-tight tracking-[-0.03em] text-balance break-words">
        {t('greeting', { name: user.displayName })}
      </h1>
      <p className="mt-2 max-w-[56ch] leading-relaxed text-fg-2">{t('lead')}</p>

      <div className="mt-10 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="grid min-w-0 gap-5">
          <Panel title={t('createTitle')} titleId="create-room">
            {user.isGuest ? (
              <p className="text-sm leading-relaxed text-fg-2">{t('guestCreate')}</p>
            ) : (
              <CreateRoom
                onCreated={(room) => {
                  setCreated(room.slug);
                  rooms.reload();
                }}
              />
            )}
            <div className="mt-6 border-t border-white/[0.07] pt-5">
              <h3 className="mb-3 text-sm font-medium">{t('joinTitle')}</h3>
              <JoinByCode />
            </div>
          </Panel>
          {user.isGuest ? null : (
            <Panel title={t('roomsTitle')} titleId="your-rooms">
              <RoomsList rooms={rooms} highlight={created} />
            </Panel>
          )}
        </div>

        <div className="grid min-w-0 gap-5">
          {user.isGuest ? null : <FriendsPanel />}
          <Panel title={t('partiesTitle')} titleId="parties">
            <div className="flex gap-3 text-sm leading-relaxed text-fg-2">
              <CalendarClock aria-hidden className="mt-0.5 size-4 shrink-0 text-fg-3" />
              <p>{t('partiesEmpty')}</p>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
