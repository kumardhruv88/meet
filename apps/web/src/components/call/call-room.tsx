'use client';

import {
  LiveKitRoom,
  RoomAudioRenderer,
  useConnectionQualityIndicator,
  useConnectionState,
  useLocalParticipant,
  useParticipants,
  useRoomContext,
} from '@livekit/components-react';
import {
  ConnectionQuality,
  ConnectionState,
  DisconnectReason,
  RoomEvent,
  Track,
  VideoPresets,
  VideoQuality,
  type RemoteTrackPublication,
  type RoomOptions,
} from 'livekit-client';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from '../../i18n/navigation';
import type { PublicUser } from '../../lib/api';
import { canModerate, formatDuration, isRole, type Role } from '../../lib/call';
import type { DevicePrefs } from '../../lib/devices';
import { useExtensionLink } from '../../lib/extension';
import { useSession } from '../../lib/session';
import type { Ticket } from '../../realtime/client';
import {
  RealtimeProvider,
  useChatState,
  useRoomState,
  useSyncState,
} from '../../realtime/provider';
import type { JoinedRoom } from '../prejoin/prejoin';
import { ChatPanel, useChatHistory } from './chat-panel';
import { ControlBar } from './control-bar';
import { PeoplePanel } from './people-panel';
import { RoomListPanel } from './room-list-panel';
import { GamePanel } from '../games/game-panel';
import { LivePanel } from '../live/live-panel';
import { useGameLatency } from '../live/use-game-latency';
import { useQoeReporter } from './use-qoe-reporter';
import { E2eeActivator, EncryptionBadge, useRoomEncryption, type RoomEncryption } from './e2ee';
import { InviteButton } from './invite-button';
import { Stage, type ViewMode } from './stage';

type Ending = 'left' | 'lost' | 'removed' | 'ended';

function endingFor(reason: DisconnectReason | undefined): Ending {
  switch (reason) {
    case DisconnectReason.CLIENT_INITIATED:
      return 'left';
    case DisconnectReason.PARTICIPANT_REMOVED:
      return 'removed';
    case DisconnectReason.ROOM_DELETED:
      return 'ended';
    default:
      return 'lost';
  }
}

export function CallRoom({
  join,
  prefs,
  onRejoin,
}: {
  join: JoinedRoom;
  prefs: DevicePrefs;
  onRejoin: () => void;
}) {
  const t = useTranslations('call');
  const { request, state: session } = useSession();
  const [ending, setEnding] = useState<Ending | null>(null);
  const slug = join.room.slug;
  const getTicket = useCallback(
    () => request<Ticket>(`/v1/rooms/${slug}/ticket`, { method: 'POST' }),
    [request, slug],
  );
  // Streaming tabs (through the extension) join the room alongside this call.
  useExtensionLink({
    slug,
    title: join.room.name,
    me: session.status === 'signedIn' ? session.user.id : null,
    getTicket,
  });

  const encryption = useRoomEncryption();
  // Created once per join: LiveKitRoom reconnects if this object changes.
  const options = useMemo<RoomOptions>(
    () => ({
      adaptiveStream: true, // only download the resolution each tile is shown at
      dynacast: true, // stop sending layers nobody watches
      audioCaptureDefaults: {
        ...(prefs.audioInput === undefined ? {} : { deviceId: prefs.audioInput }),
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
      videoCaptureDefaults: {
        ...(prefs.videoInput === undefined ? {} : { deviceId: prefs.videoInput }),
        resolution: VideoPresets.h720.resolution,
      },
      ...(prefs.audioOutput === undefined ? {} : { audioOutput: { deviceId: prefs.audioOutput } }),
      publishDefaults: { simulcast: true, red: true, dtx: true },
      disconnectOnPageLeave: true,
      ...(encryption.options === null ? {} : { encryption: encryption.options }),
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- device choices apply at connect time only
    [],
  );

  if (ending !== null) {
    const title = {
      left: t('leftTitle'),
      lost: t('lostTitle'),
      removed: t('removedTitle'),
      ended: t('endedTitle'),
    }[ending];
    return (
      <div className="grid min-h-[70dvh] place-items-center">
        <div className="wa-tile w-full max-w-md p-8 text-center" role="status">
          <h1 className="text-2xl font-semibold tracking-[-0.025em]">{title}</h1>
          <p className="mt-2 text-fg-2">{join.room.name}</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            {ending === 'removed' || ending === 'ended' ? null : (
              <button
                type="button"
                onClick={onRejoin}
                className="h-11 rounded-[10px] bg-accent-solid px-5 text-[15px] font-medium text-white hover:bg-accent-solid-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
              >
                {t('rejoin')}
              </button>
            )}
            <Link
              href="/home"
              className="inline-flex h-11 items-center rounded-[10px] border border-white/10 px-5 text-[15px] font-medium hover:bg-white/[0.08] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
            >
              {t('home')}
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <RealtimeProvider
      myId={session.status === 'signedIn' ? session.user.id : null}
      initialTicket={join.ws}
      getTicket={getTicket}
    >
      <LiveKitRoom
        serverUrl={join.livekit.url}
        token={join.livekit.token}
        connect
        audio={prefs.micOn}
        video={prefs.camOn}
        options={options}
        onDisconnected={(reason) => {
          setEnding(endingFor(reason));
        }}
        className="flex h-[calc(100dvh-4rem)] min-h-[32rem] flex-col"
      >
        <E2eeActivator encryption={encryption} />
        <CallLayout join={join} encryption={encryption} />
        <RoomAudioRenderer />
      </LiveKitRoom>
    </RealtimeProvider>
  );
}

function CallLayout({ join, encryption }: { join: JoinedRoom; encryption: RoomEncryption }) {
  const t = useTranslations('call');
  const room = useRoomContext();
  const state = useConnectionState();
  const participants = useParticipants();
  const { localParticipant } = useLocalParticipant();
  const { quality } = useConnectionQualityIndicator({ participant: localParticipant });
  const { request, state: session } = useSession();
  const [view, setView] = useState<ViewMode>('grid');
  const [lowData, setLowData] = useState(false);
  const [panel, setPanel] = useState<'people' | 'chat' | 'list' | 'game' | 'live' | null>(null);
  const peopleOpen = panel === 'people';
  const chatOpen = panel === 'chat';
  const listOpen = panel === 'list';
  const gameOpen = panel === 'game';
  const liveOpen = panel === 'live';
  useGameLatency();
  useQoeReporter();
  const unread = useChatState((s) => s.unread);
  const [lobby, setLobby] = useState<PublicUser[]>([]);
  const [locked, setLocked] = useState(join.room.locked);
  const [deviceError, setDeviceError] = useState(false);
  const [startedAt] = useState(() => Date.now());
  const [now, setNow] = useState(startedAt);
  const lobbyPending = useRoomState((s) => s.lobbyPending);
  const realtime = useRoomState((s) => s.connection);
  const presence = useRoomState((s) => s.participants);
  const syncBadges = useSyncState((s) => s.badges);
  const away = useMemo(
    () =>
      new Set(
        Object.entries(presence)
          .filter(([, p]) => p.status === 'away')
          .map(([id]) => id),
      ),
    [presence],
  );

  const myRole: Role = isRole(join.room.myRole) ? join.room.myRole : 'guest';
  const slug = join.room.slug;
  const moderator = canModerate(myRole);
  const canShare = myRole !== 'guest' || join.room.settings?.guestsCanShare === true;

  useEffect(() => {
    const id = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(id);
    };
  }, []);

  // Low-data mode: ask the SFU for the smallest layer of everyone's video, now and as people join.
  useEffect(() => {
    const quality = lowData ? VideoQuality.LOW : VideoQuality.HIGH;
    const apply = (pub: RemoteTrackPublication) => {
      if (pub.kind === Track.Kind.Video) pub.setVideoQuality(quality);
    };
    for (const p of room.remoteParticipants.values()) p.trackPublications.forEach(apply);
    if (!lowData) return;
    const onPublished = (pub: RemoteTrackPublication) => {
      apply(pub);
    };
    room.on(RoomEvent.TrackPublished, onPublished);
    return () => {
      room.off(RoomEvent.TrackPublished, onPublished);
    };
  }, [lowData, room]);

  // Hosts see people knocking: the room channel announces every lobby change, and a
  // reconnect brings a fresh count, so the list is fetched only when it can differ.
  const realtimeOpen = realtime.status === 'open';
  const loadLobby = useCallback(() => {
    if (!moderator) return;
    request<PublicUser[]>(`/v1/rooms/${slug}/requests`).then(setLobby, () => undefined);
  }, [moderator, request, slug]);
  useEffect(() => {
    if (moderator && realtimeOpen) loadLobby();
  }, [moderator, realtimeOpen, lobbyPending, loadLobby]);

  const inCall = useMemo(() => new Set(participants.map((p) => p.identity)), [participants]);
  const leave = useCallback(() => {
    void room.disconnect();
  }, [room]);
  const closePanel = useCallback(() => {
    setPanel(null);
  }, []);
  useChatHistory(slug);

  const netTone =
    quality === ConnectionQuality.Excellent || quality === ConnectionQuality.Good
      ? 'bg-emerald-400'
      : quality === ConnectionQuality.Poor
        ? 'bg-amber-400'
        : quality === ConnectionQuality.Lost
          ? 'bg-accent'
          : 'bg-white/30';
  const netLabel = {
    [ConnectionQuality.Excellent]: t('net_excellent'),
    [ConnectionQuality.Good]: t('net_good'),
    [ConnectionQuality.Poor]: t('net_poor'),
    [ConnectionQuality.Lost]: t('net_lost'),
    [ConnectionQuality.Unknown]: t('net_unknown'),
  }[quality];

  return (
    <>
      <div className="flex items-center gap-3 pb-3">
        <span className="flex items-center gap-1.5 rounded-full bg-accent-solid px-2.5 py-1 text-[12px] font-medium text-white tabular-nums">
          <span className="wa-live-dot size-1.5 rounded-full bg-white" />
          {formatDuration(now - startedAt)}
        </span>
        <h1 className="min-w-0 truncate text-[15px] font-medium">{join.room.name}</h1>
        <span className="hidden text-[13px] text-fg-3 sm:inline" translate="no">
          {slug}
        </span>
        {encryption.key === null ? <InviteButton slug={slug} /> : null}
        <EncryptionBadge slug={slug} encryption={encryption} />
        <span className="ml-auto flex items-center gap-2 text-[13px] text-fg-2">
          <span className={`size-2 rounded-full ${netTone}`} aria-hidden />
          <span className="sr-only sm:not-sr-only">{netLabel}</span>
          <span className="text-fg-3" aria-hidden>
            ·
          </span>
          <span>{t('peopleCount', { count: participants.length })}</span>
        </span>
      </div>

      {state === ConnectionState.Reconnecting ||
      state === ConnectionState.SignalReconnecting ||
      // A single quick retry of the room channel is not worth a banner.
      (realtime.status === 'reconnecting' && realtime.attempt >= 2) ? (
        <p
          role="status"
          className="mb-3 rounded-[10px] border border-amber-400/30 bg-amber-400/10 px-4 py-2 text-sm text-amber-100"
        >
          {t('reconnecting')}
        </p>
      ) : null}
      {deviceError ? (
        <p
          role="alert"
          className="mb-3 rounded-[10px] border border-accent/30 bg-accent/10 px-4 py-2 text-sm"
        >
          {t('deviceError')}
        </p>
      ) : null}

      <div className="flex min-h-0 flex-1 gap-3">
        <div className="relative min-h-0 min-w-0 flex-1">
          {state === ConnectionState.Connecting ? (
            <div className="grid size-full place-items-center rounded-2xl bg-white/[0.03]">
              <p role="status" className="flex items-center gap-2 text-fg-2">
                <span className="wa-live-dot size-2 rounded-full bg-accent" />
                {t('connecting')}
              </p>
            </div>
          ) : (
            <Stage view={view} />
          )}
        </div>
        {peopleOpen && session.status === 'signedIn' ? (
          <div className="fixed inset-x-3 bottom-24 top-20 z-30 md:static md:inset-auto md:z-auto md:w-80 md:shrink-0">
            <PeoplePanel
              slug={slug}
              myId={session.user.id}
              myRole={myRole}
              inCall={inCall}
              away={away}
              syncBadges={syncBadges}
              lobby={lobby}
              onLobbyChange={loadLobby}
              locked={locked}
              onLockedChange={setLocked}
              onClose={closePanel}
            />
          </div>
        ) : null}
        {chatOpen ? (
          <div className="fixed inset-x-3 bottom-24 top-20 z-30 md:static md:inset-auto md:z-auto md:w-80 md:shrink-0">
            <ChatPanel
              slug={slug}
              moderator={moderator}
              initialRules={{
                slowModeSeconds: join.room.settings?.slowModeSeconds ?? 0,
                profanityFilter: join.room.settings?.profanityFilter ?? false,
              }}
              onClose={closePanel}
            />
          </div>
        ) : null}
        {listOpen ? (
          <div className="fixed inset-x-3 bottom-24 top-20 z-30 md:static md:inset-auto md:z-auto md:w-80 md:shrink-0">
            <RoomListPanel slug={slug} canPlay={canShare} onClose={closePanel} />
          </div>
        ) : null}
        {gameOpen ? (
          <div className="fixed inset-x-3 bottom-24 top-20 z-30 md:static md:inset-auto md:z-auto md:w-[420px] md:shrink-0">
            <GamePanel slug={slug} onClose={closePanel} />
          </div>
        ) : null}
        {liveOpen ? (
          <div className="fixed inset-x-3 bottom-24 top-20 z-30 md:static md:inset-auto md:z-auto md:w-[380px] md:shrink-0">
            <LivePanel slug={slug} onClose={closePanel} />
          </div>
        ) : null}
      </div>

      <div className="pt-4">
        <ControlBar
          view={view}
          onView={setView}
          lowData={lowData}
          onLowData={() => {
            setLowData((v) => !v);
          }}
          peopleOpen={peopleOpen}
          onPeople={() => {
            setPanel((v) => (v === 'people' ? null : 'people'));
          }}
          chatOpen={chatOpen}
          onChat={() => {
            setPanel((v) => (v === 'chat' ? null : 'chat'));
          }}
          listOpen={listOpen}
          onList={() => {
            setPanel((v) => (v === 'list' ? null : 'list'));
          }}
          gameOpen={gameOpen}
          onGame={() => {
            setPanel((v) => (v === 'game' ? null : 'game'));
          }}
          liveOpen={liveOpen}
          onLive={
            encryption.key === null
              ? () => {
                  setPanel((v) => (v === 'live' ? null : 'live'));
                }
              : undefined
          }
          unread={chatOpen ? 0 : unread}
          lobbyCount={lobby.length}
          canShare={canShare}
          onLeave={leave}
          onDeviceError={() => {
            setDeviceError(true);
          }}
        />
      </div>
    </>
  );
}
