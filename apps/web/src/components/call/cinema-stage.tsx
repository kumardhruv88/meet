'use client';

import {
  isTrackReference,
  useIsMuted,
  useIsSpeaking,
  useSpeakingParticipants,
  VideoTrack,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { RemoteParticipant, Track } from 'livekit-client';
import { Maximize, Minimize, Users, Volume1, Volume2, VolumeX } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import { DUCKED_VOLUME } from '../../lib/cinema';
import { Avatar } from '../home/panel';
import { SubtitleOverlay } from './local-file';
import { ParticipantTile } from './participant-tile';

const MAX_BUBBLES = 6;

/**
 * Theater layout for a shared screen: the movie fills the stage, cams float as
 * small bubbles on the side, and each viewer has their own movie volume. While
 * people talk, the movie dips so voices stay clear ("ducking").
 */
export function CinemaStage({
  screen,
  cameras,
}: {
  screen: TrackReferenceOrPlaceholder;
  cameras: TrackReferenceOrPlaceholder[];
}) {
  const t = useTranslations('call');
  const frameRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [showCams, setShowCams] = useState(true);
  const [volume, setVolume] = useState(1);
  const [duck, setDuck] = useState(true);
  const speakers = useSpeakingParticipants();
  const sharer = screen.participant;
  const remote = sharer instanceof RemoteParticipant ? sharer : null;
  const talking = speakers.length > 0;

  // Movie volume for this viewer only; the sharer hears their own tab directly.
  const effective = duck && talking ? volume * DUCKED_VOLUME : volume;
  useEffect(() => {
    remote?.setVolume(effective, Track.Source.ScreenShareAudio);
  }, [remote, effective]);

  useEffect(() => {
    const onChange = () => {
      setFullscreen(document.fullscreenElement === frameRef.current);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
    };
  }, []);

  const toggleFullscreen = () => {
    if (document.fullscreenElement !== null) void document.exitFullscreen();
    else void frameRef.current?.requestFullscreen();
  };

  const control =
    'grid size-9 place-items-center rounded-full bg-black/60 text-white backdrop-blur transition-colors hover:bg-black/80 focus-visible:outline-2 focus-visible:outline-white';
  const VolumeIcon = volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <div
      ref={frameRef}
      className="group/cinema relative size-full min-h-0 overflow-hidden rounded-2xl bg-black"
      onDoubleClick={toggleFullscreen}
    >
      <ParticipantTile trackRef={screen} />
      <SubtitleOverlay sharerIsLocal={sharer.isLocal} />

      {showCams ? <CamBubbles cameras={cameras} /> : null}

      <div className="absolute bottom-3 right-3 flex items-center gap-2 opacity-100 transition-opacity sm:opacity-0 sm:group-hover/cinema:opacity-100 sm:focus-within:opacity-100">
        {remote !== null ? (
          <div className="flex h-9 items-center gap-2 rounded-full bg-black/60 pl-2.5 pr-3 text-white backdrop-blur">
            <button
              type="button"
              aria-label={volume === 0 ? t('cinema_unmute') : t('cinema_mute')}
              onClick={() => {
                setVolume((v) => (v === 0 ? 1 : 0));
              }}
            >
              <VolumeIcon aria-hidden className="size-4" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={volume}
              aria-label={t('cinema_volume')}
              onChange={(e) => {
                setVolume(Number(e.target.value));
              }}
              className="h-1 w-20 accent-white sm:w-28"
            />
            <label className="ml-1 flex cursor-pointer items-center gap-1 text-[11px]">
              <input
                type="checkbox"
                checked={duck}
                onChange={(e) => {
                  setDuck(e.target.checked);
                }}
                className="size-3 accent-white"
              />
              {t('cinema_duck')}
            </label>
          </div>
        ) : null}
        <button
          type="button"
          aria-pressed={!showCams}
          aria-label={showCams ? t('cinema_hideCams') : t('cinema_showCams')}
          title={showCams ? t('cinema_hideCams') : t('cinema_showCams')}
          onClick={() => {
            setShowCams((v) => !v);
          }}
          className={control}
        >
          <Users aria-hidden className="size-4" />
        </button>
        <button
          type="button"
          aria-label={fullscreen ? t('cinema_exitFullscreen') : t('cinema_fullscreen')}
          title={fullscreen ? t('cinema_exitFullscreen') : t('cinema_fullscreen')}
          onClick={toggleFullscreen}
          className={control}
        >
          {fullscreen ? (
            <Minimize aria-hidden className="size-4" />
          ) : (
            <Maximize aria-hidden className="size-4" />
          )}
        </button>
      </div>
    </div>
  );
}

/** Floating camera bubbles over a movie or video (speaking ring included). */
export function CamBubbles({ cameras }: { cameras: TrackReferenceOrPlaceholder[] }) {
  const bubbles = cameras.slice(0, MAX_BUBBLES);
  const extra = cameras.length - bubbles.length;
  if (bubbles.length === 0) return null;
  return (
    <ul className="pointer-events-none absolute right-3 top-3 flex max-h-[calc(100%-6rem)] flex-col gap-2 overflow-hidden">
      {bubbles.map((cam) => (
        <li key={`${cam.participant.identity}:${cam.source}`}>
          <CamBubble trackRef={cam} />
        </li>
      ))}
      {extra > 0 ? (
        <li className="grid size-16 place-items-center rounded-full bg-black/60 text-[13px] font-medium text-white backdrop-blur sm:size-20">
          +{extra}
        </li>
      ) : null}
    </ul>
  );
}

function CamBubble({ trackRef }: { trackRef: TrackReferenceOrPlaceholder }) {
  const { participant } = trackRef;
  const speaking = useIsSpeaking(participant);
  const camMuted = useIsMuted(trackRef);
  const name =
    participant.name !== undefined && participant.name !== ''
      ? participant.name
      : participant.identity;
  return (
    <div
      title={name}
      className={`relative size-16 overflow-hidden rounded-full bg-[#170a0c] shadow-lg transition-shadow sm:size-20 ${
        speaking
          ? 'shadow-[0_0_0_3px_#ff4545,0_0_24px_-4px_rgb(255_69_69/0.8)]'
          : 'shadow-[0_0_0_2px_rgb(255_255_255/0.15)]'
      }`}
    >
      {isTrackReference(trackRef) && !camMuted ? (
        <VideoTrack
          trackRef={trackRef}
          className={`size-full object-cover ${participant.isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="grid size-full place-items-center">
          <Avatar name={name} url={null} />
        </div>
      )}
    </div>
  );
}
