'use client';

import {
  isTrackReference,
  useConnectionQualityIndicator,
  useIsMuted,
  useIsSpeaking,
  VideoTrack,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { ConnectionQuality, Track } from 'livekit-client';
import { MicOff, MonitorUp } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRoomState } from '../../realtime/provider';
import { Avatar } from '../home/panel';

/** One person (or their shared screen) on the stage, with the speaking ring from the reference. */
export function ParticipantTile({
  trackRef,
  compact = false,
}: {
  trackRef: TrackReferenceOrPlaceholder;
  compact?: boolean;
}) {
  const t = useTranslations('call');
  const { participant } = trackRef;
  const isScreen = trackRef.source === Track.Source.ScreenShare;
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const camMuted = useIsMuted(trackRef);
  const { quality } = useConnectionQualityIndicator({ participant });
  const name =
    participant.name !== undefined && participant.name !== ''
      ? participant.name
      : participant.identity;
  const label = participant.isLocal ? `${name} (${t('you')})` : name;
  const showVideo = isTrackReference(trackRef) && !camMuted;
  const live = useRoomState((s) => (isScreen ? s.live[participant.identity] : undefined));

  return (
    <div
      className={`relative size-full min-h-0 overflow-hidden rounded-2xl bg-[#170a0c] transition-shadow duration-200 ${
        speaking && !isScreen
          ? 'shadow-[inset_0_0_0_2px_#ff4545,0_0_32px_-6px_rgb(255_69_69/0.7)]'
          : 'shadow-[inset_0_0_0_1px_rgb(255_255_255/0.07)]'
      }`}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={`size-full ${isScreen ? 'object-contain bg-black' : 'object-cover'} ${participant.isLocal && !isScreen ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="grid size-full place-items-center bg-[radial-gradient(60%_60%_at_50%_45%,rgb(255_69_69/0.12),transparent)]">
          <span className={compact ? 'scale-125' : 'scale-[2.2]'}>
            <Avatar name={name} url={null} />
          </span>
        </div>
      )}

      <div className="absolute inset-x-2 bottom-2 flex items-center gap-1.5">
        <span className="flex min-w-0 items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[12px] font-medium backdrop-blur">
          {isScreen ? <MonitorUp aria-hidden className="size-3.5 shrink-0 text-accent" /> : null}
          {micMuted && !isScreen ? (
            <MicOff aria-label={t('muted')} className="size-3.5 shrink-0 text-accent" />
          ) : null}
          <span className="truncate">
            {isScreen ? (participant.isLocal ? t('yourScreen') : t('sharing', { name })) : label}
          </span>
        </span>
      </div>
      {live === undefined ? null : (
        <span className="absolute left-2 top-2 flex items-center gap-1.5 rounded-[6px] bg-red-600 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-white shadow-lg">
          <span className="size-1.5 animate-pulse rounded-full bg-white" />
          {t('live')}
          {live.filter((d) => d.state === 'live').length > 0 ? (
            <span className="font-medium normal-case tracking-normal opacity-90">
              �{' '}
              {live
                .filter((d) => d.state === 'live')
                .map((d) => d.name)
                .join(', ')}
            </span>
          ) : null}
        </span>
      )}
      {quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost ? (
        <span
          title={quality === ConnectionQuality.Lost ? t('net_lost') : t('net_poor')}
          className="absolute right-2 top-2 size-2.5 rounded-full bg-amber-400 shadow-[0_0_0_3px_rgb(0_0_0/0.5)]"
        />
      ) : null}
    </div>
  );
}
