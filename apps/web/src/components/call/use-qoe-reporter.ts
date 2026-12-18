'use client';

import { useRoomContext } from '@livekit/components-react';
import { Track } from 'livekit-client';
import { useEffect } from 'react';
import {
  QOE_INTERVAL_MS,
  digest,
  readCounters,
  takeDrift,
  type QoeCounters,
  type QoeKind,
} from '../../lib/qoe';
import { useSession } from '../../lib/session';

const CONTENT = new Set<Track.Source>([Track.Source.ScreenShare, Track.Source.ScreenShareAudio]);

/** Posts a QoE digest for shared content and for the call every 30 s (docs/05 §8). */
export function useQoeReporter(): void {
  const room = useRoomContext();
  const { request, state } = useSession();
  const signedIn = state.status === 'signedIn';

  useEffect(() => {
    if (!signedIn) return;
    let last: Record<QoeKind, QoeCounters> | null = null;
    let busy = false;

    const sample = async (): Promise<void> => {
      if (busy || document.visibilityState === 'hidden') return;
      busy = true;
      try {
        const totals: Record<QoeKind, QoeCounters> = {
          content: readCounters([], 0),
          call: readCounters([], 0),
        };
        const seconds = QOE_INTERVAL_MS / 1000;
        for (const p of room.remoteParticipants.values()) {
          for (const pub of p.trackPublications.values()) {
            const track = pub.track;
            if (track === undefined) continue;
            const stats = await track.getRTCStatsReport();
            if (stats === undefined) continue;
            const kind: QoeKind = CONTENT.has(pub.source) ? 'content' : 'call';
            readCounters(
              stats.values() as Iterable<Record<string, unknown>>,
              seconds,
              totals[kind],
            );
          }
        }
        if (last !== null) {
          const drift = takeDrift();
          for (const kind of ['content', 'call'] as const) {
            const measured = digest(kind, last[kind], totals[kind]);
            const body =
              kind === 'content' && drift !== null
                ? { ...(measured ?? { kind }), driftMs: drift }
                : measured;
            if (body !== null) {
              void request('/v1/telemetry/qoe', { method: 'POST', body }).catch(() => undefined);
            }
          }
        }
        last = totals;
      } finally {
        busy = false;
      }
    };

    const timer = window.setInterval(() => void sample(), QOE_INTERVAL_MS);
    void sample();
    return () => {
      window.clearInterval(timer);
    };
  }, [room, request, signedIn]);
}
