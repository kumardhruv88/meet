'use client';

import {
  useSpeakingParticipants,
  useTracks,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { syncSiteOf } from '@watchalong/protocol';
import { Track } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { gridColumns } from '../../lib/call';
import { useSyncState } from '../../realtime/provider';
import { CinemaStage } from './cinema-stage';
import { ExtensionStage } from './extension-stage';
import { playerSourceOf, WatchStage } from './watch-stage';
import { ParticipantTile } from './participant-tile';

export type ViewMode = 'grid' | 'speaker';

const keyOf = (ref: TrackReferenceOrPlaceholder) => `${ref.participant.identity}:${ref.source}`;

function useNarrow() {
  const ref = useRef<HTMLDivElement>(null);
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (node === null) return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry !== undefined) setNarrow(entry.contentRect.width < 640);
    });
    observer.observe(node);
    return () => {
      observer.disconnect();
    };
  }, []);
  return { ref, narrow };
}

/** Grid of everyone, or one focus tile (a shared screen, else the active speaker) plus a filmstrip. */
export function Stage({ view }: { view: ViewMode }) {
  const tracks = useTracks(
    [
      { source: Track.Source.Camera, withPlaceholder: true },
      { source: Track.Source.ScreenShare, withPlaceholder: false },
    ],
    { onlySubscribed: false },
  );
  const speakers = useSpeakingParticipants();
  const { ref, narrow } = useNarrow();
  // Remember the last person who spoke, so the focus doesn't jump to nobody during silence.
  const [lastSpeaker, setLastSpeaker] = useState<string | null>(null);
  const loudest = speakers.find((p) => !p.isLocal)?.identity ?? null;
  if (loudest !== null && loudest !== lastSpeaker) setLastSpeaker(loudest);

  const screens = tracks.filter((t) => t.source === Track.Source.ScreenShare);
  const cameras = tracks.filter((t) => t.source === Track.Source.Camera);
  const focusMode = view === 'speaker' || screens.length > 0;

  // The room is watching a YouTube video together.
  const playback = useSyncState((s) => s.playback);
  if (playback !== null && playback.status !== 'ended' && playerSourceOf(playback) !== null)
    return (
      <div ref={ref} className="size-full min-h-0">
        <WatchStage playback={playback} cameras={cameras} />
      </div>
    );

  // The room is watching on a streaming site, each person in their own tab.
  if (playback !== null && playback.status !== 'ended' && syncSiteOf(playback.mediaId) !== null)
    return (
      <div ref={ref} className="size-full min-h-0">
        <ExtensionStage playback={playback} cameras={cameras} />
      </div>
    );

  // Someone is sharing: theater layout, the movie first and cams as bubbles.
  const shared = screens[0];
  if (shared !== undefined)
    return (
      <div ref={ref} className="size-full min-h-0">
        <CinemaStage screen={shared} cameras={cameras} />
      </div>
    );

  if (focusMode && tracks.length > 1) {
    const focus =
      screens[0] ??
      cameras.find((t) => t.participant.identity === lastSpeaker) ??
      cameras.find((t) => !t.participant.isLocal) ??
      cameras[0];
    const strip = tracks.filter((t) => focus === undefined || keyOf(t) !== keyOf(focus));
    return (
      <div ref={ref} className="flex size-full min-h-0 flex-col gap-3 lg:flex-row">
        <div className="min-h-0 flex-1">
          {focus === undefined ? null : <ParticipantTile trackRef={focus} />}
        </div>
        <div className="flex h-28 shrink-0 gap-3 overflow-x-auto lg:h-auto lg:w-56 lg:flex-col lg:overflow-y-auto lg:overflow-x-hidden">
          {strip.map((t) => (
            <div key={keyOf(t)} className="aspect-video h-full shrink-0 lg:h-auto lg:w-full">
              <ParticipantTile trackRef={t} compact />
            </div>
          ))}
        </div>
      </div>
    );
  }

  const columns = gridColumns(tracks.length, narrow);
  const rows = Math.ceil(tracks.length / columns);
  return (
    <div
      ref={ref}
      className="grid size-full min-h-0 gap-3"
      style={{
        gridTemplateColumns: `repeat(${String(columns)}, minmax(0, 1fr))`,
        gridTemplateRows: `repeat(${String(rows)}, minmax(0, 1fr))`,
      }}
    >
      {tracks.map((t) => (
        <ParticipantTile key={keyOf(t)} trackRef={t} compact={tracks.length > 4} />
      ))}
    </div>
  );
}
