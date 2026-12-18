'use client';

import type { LocalVideoTrack } from 'livekit-client';
import { useEffect, useRef, useState } from 'react';
import { kbps, type SenderSample } from '../../lib/live';

export interface SenderHealth {
  fps: number;
  kbps: number;
  width: number;
  height: number;
  /** Why the encoder holds back: `bandwidth`, `cpu` or `none`. */
  limitation: string | undefined;
}

/** Samples the outgoing screen share once a second (GL-10). */
export function useSenderHealth(track: LocalVideoTrack | undefined): SenderHealth | null {
  const [health, setHealth] = useState<SenderHealth | null>(null);
  const last = useRef<SenderSample | null>(null);
  useEffect(() => {
    last.current = null;
    if (track === undefined) return;
    let cancelled = false;
    const tick = async () => {
      const layers = await track.getSenderStats().catch(() => []);
      if (cancelled || layers.length === 0) return;
      const top = layers.reduce((a, b) => (b.frameWidth > a.frameWidth ? b : a));
      const sample = {
        bytes: layers.reduce((sum, l) => sum + (l.bytesSent ?? 0), 0),
        at: Date.now(),
      };
      const rate = kbps(last.current, sample);
      last.current = sample;
      setHealth({
        fps: Math.round(top.framesPerSecond),
        kbps: rate,
        width: top.frameWidth,
        height: top.frameHeight,
        limitation: top.qualityLimitationReason,
      });
    };
    const id = setInterval(() => {
      void tick();
    }, 1000);
    return () => {
      cancelled = true;
      clearInterval(id);
      setHealth(null);
    };
  }, [track]);
  return health;
}
