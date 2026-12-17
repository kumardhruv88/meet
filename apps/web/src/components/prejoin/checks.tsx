'use client';

import { useEffect, useRef, useState } from 'react';
import { API_URL } from '../../lib/api';
import { classifyNetwork, micLevel, type NetworkQuality } from '../../lib/devices';

type SinkContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };

/** A live input meter: drawn on each animation frame without re-rendering React. */
export function MicMeter({ stream, label }: { stream: MediaStream | null; label: string }) {
  const bar = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const track = stream?.getAudioTracks()[0];
    if (stream === null || track === undefined) return;
    const ctx = new AudioContext();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    ctx.createMediaStreamSource(new MediaStream([track])).connect(analyser);
    const data = new Uint8Array(analyser.fftSize);
    let frame = 0;
    let smooth = 0;
    const draw = () => {
      analyser.getByteTimeDomainData(data);
      smooth = Math.max(micLevel(data), smooth * 0.85);
      if (bar.current !== null) bar.current.style.transform = `scaleX(${smooth.toFixed(3)})`;
      frame = requestAnimationFrame(draw);
    };
    draw();
    return () => {
      cancelAnimationFrame(frame);
      void ctx.close();
    };
  }, [stream]);

  return (
    <span
      role="img"
      aria-label={label}
      className="block h-1.5 w-full overflow-hidden rounded-full bg-white/10"
    >
      <span
        ref={bar}
        className="block h-full w-full origin-left scale-x-0 rounded-full bg-accent"
      />
    </span>
  );
}

/** Two short tones through the chosen speaker, so people can hear which output is active. */
export function playTestTone(outputId: string | undefined): Promise<void> {
  const ctx: SinkContext = new AudioContext();
  const sink =
    outputId !== undefined && typeof ctx.setSinkId === 'function'
      ? ctx.setSinkId(outputId)
      : Promise.resolve();
  return sink.then(
    () =>
      new Promise<void>((resolve) => {
        const gain = ctx.createGain();
        gain.connect(ctx.destination);
        const now = ctx.currentTime;
        [0, 0.35].forEach((offset, i) => {
          const osc = ctx.createOscillator();
          osc.frequency.value = i === 0 ? 660 : 880;
          osc.connect(gain);
          osc.start(now + offset);
          osc.stop(now + offset + 0.22);
        });
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.25, now + 0.03);
        gain.gain.setValueAtTime(0.25, now + 0.55);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.6);
        setTimeout(() => {
          void ctx.close();
          resolve();
        }, 700);
      }),
  );
}

/** Pings the API a few times and rates the connection. */
export function useNetworkCheck() {
  const [result, setResult] = useState<{ quality: NetworkQuality | 'checking'; ms: number | null }>(
    {
      quality: 'checking',
      ms: null,
    },
  );

  useEffect(() => {
    const controller = new AbortController();
    const run = async () => {
      const rtts: number[] = [];
      for (let i = 0; i < 4; i++) {
        const started = performance.now();
        try {
          await fetch(`${API_URL}/health`, { cache: 'no-store', signal: controller.signal });
          if (i > 0) rtts.push(performance.now() - started); // first request pays for TLS/DNS
        } catch {
          if (controller.signal.aborted) return;
        }
      }
      setResult(classifyNetwork(rtts));
    };
    void run();
    return () => {
      controller.abort();
    };
  }, []);

  return result;
}
