'use client';

import { useTracks } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect } from 'react';
import { GAME_JITTER_MS } from '../../lib/live';
import { useRoomState } from '../../realtime/provider';

type Tunable = RTCRtpReceiver & { jitterBufferTarget?: number | null };

/**
 * Game streams are interactive, so viewers keep a small jitter buffer
 * (docs/17 §3); movies keep the browser's default for smoothness.
 */
export function useGameLatency(): void {
  const live = useRoomState((s) => s.live);
  const tracks = useTracks([Track.Source.ScreenShare, Track.Source.ScreenShareAudio], {
    onlySubscribed: true,
  });
  useEffect(() => {
    for (const ref of tracks) {
      if (ref.participant.isLocal) continue;
      const receiver = (ref.publication.track as { receiver?: Tunable } | undefined)?.receiver;
      if (receiver === undefined || !('jitterBufferTarget' in receiver)) continue;
      receiver.jitterBufferTarget = ref.participant.identity in live ? GAME_JITTER_MS : null;
    }
  }, [tracks, live]);
}
