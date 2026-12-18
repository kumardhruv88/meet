'use client';

import { useLocalParticipant } from '@livekit/components-react';
import { Track, type LocalTrackPublication } from 'livekit-client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { SHARE_PRESETS } from '../../lib/cinema';
import {
  desktopCapabilities,
  pipelineStart,
  pipelineStop,
  pipelineWrite,
  saveClip,
  type DesktopCapabilities,
} from '../../lib/desktop';
import { fileName, pickMimeType } from '../../lib/studio/clips';
import {
  DEFAULT_CHANNELS,
  dbfs,
  gainFor,
  rms,
  type ChannelId,
  type ChannelState,
} from '../../lib/studio/mixer';
import { layout, type SceneId } from '../../lib/studio/scenes';

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 60;
const VIDEO_BPS = 6_000_000;
const CLIP_BUFFER_S = 60;

interface Rig {
  display: MediaStream;
  game: HTMLVideoElement;
  cam: { stream: MediaStream; video: HTMLVideoElement } | null;
  canvas: HTMLCanvasElement;
  audio: AudioContext;
  out: MediaStreamAudioDestinationNode;
  channels: Record<
    ChannelId,
    { gain: GainNode; meter: AnalyserNode; stop?: () => void } | undefined
  >;
  published: LocalTrackPublication[];
  recorder: MediaRecorder | null;
  chunks: Blob[];
  stopDraw: () => void;
}

export interface StudioText {
  starting: string;
  brb: string;
  name: string;
}

export type Levels = Record<ChannelId, number>;

/**
 * The Go Live studio (docs/17 GL-3/4/7/8): captures the game, composes the
 * chosen scene on a 1080p60 canvas with the webcam, mixes game, mic and
 * music, and publishes the result as the room's screen share. Recording and
 * clips go through the desktop app's FFmpeg when present; in a browser a
 * recording downloads as WebM.
 */
export function useStudio(text: StudioText) {
  const { localParticipant } = useLocalParticipant();
  const rig = useRef<Rig | null>(null);
  const sceneRef = useRef<SceneId>('main');
  const textRef = useRef(text);
  textRef.current = text;
  const [active, setActive] = useState(false);
  const [scene, setSceneState] = useState<SceneId>('main');
  const [channels, setChannels] = useState(DEFAULT_CHANNELS);
  const [levels, setLevels] = useState<Levels>({ game: -60, mic: -60, music: -60 });
  const [camOn, setCamOn] = useState(false);
  const [recording, setRecording] = useState<number | null>(null);
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [desktop, setDesktop] = useState<DesktopCapabilities | null>(null);
  const [directRtmp, setDirectRtmp] = useState<string[]>([]);

  useEffect(() => {
    void desktopCapabilities().then(setDesktop, () => {
      setDesktop(null);
    });
  }, []);

  const setScene = useCallback((next: SceneId) => {
    sceneRef.current = next;
    setSceneState(next);
  }, []);

  const addChannel = useCallback((id: ChannelId, node: AudioNode, stop?: () => void) => {
    const r = rig.current;
    if (r === null) return;
    r.channels[id]?.stop?.();
    const gain = r.audio.createGain();
    const meter = r.audio.createAnalyser();
    meter.fftSize = 1024;
    node.connect(gain).connect(meter).connect(r.out);
    r.channels[id] = { gain, meter, ...(stop === undefined ? {} : { stop }) };
  }, []);

  // Faders follow state.
  useEffect(() => {
    const r = rig.current;
    if (r === null) return;
    for (const id of Object.keys(channels) as ChannelId[]) {
      const ch = r.channels[id];
      if (ch !== undefined)
        ch.gain.gain.setTargetAtTime(gainFor(channels[id]), r.audio.currentTime, 0.02);
    }
  }, [channels, active]);

  /** Restarts the desktop pipeline and its recorder feed (record or RTMP changed). */
  const feedDesktop = useCallback(
    async (record: boolean, rtmp: string[]) => {
      const r = rig.current;
      if (r === null || desktop?.ffmpeg !== true) return;
      r.recorder?.stop();
      await pipelineStop().catch(() => undefined);
      await pipelineStart({
        rtmp,
        record,
        clipSeconds: CLIP_BUFFER_S,
        fps: FPS,
        videoKbps: VIDEO_BPS / 1000,
      });
      const stream = new MediaStream([
        ...r.canvas.captureStream(FPS).getVideoTracks(),
        ...r.out.stream.getAudioTracks(),
      ]);
      const mime = pickMimeType((t) => MediaRecorder.isTypeSupported(t)) ?? 'video/webm';
      const recorder = new MediaRecorder(stream, {
        mimeType: mime,
        videoBitsPerSecond: VIDEO_BPS * 1.5,
      });
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0)
          void e.data.arrayBuffer().then((b) => pipelineWrite(new Uint8Array(b)));
      };
      recorder.start(250);
      r.recorder = recorder;
    },
    [desktop],
  );

  const stop = useCallback(async () => {
    const r = rig.current;
    rig.current = null;
    setActive(false);
    setRecording(null);
    setSourceLabel(null);
    if (r === null) return;
    r.stopDraw();
    if (r.recorder?.state === 'recording') r.recorder.stop();
    if (desktop?.ffmpeg === true) await pipelineStop().catch(() => undefined);
    for (const pub of r.published)
      if (pub.track !== undefined) await localParticipant.unpublishTrack(pub.track);
    for (const t of r.display.getTracks()) t.stop();
    r.cam?.stream.getTracks().forEach((t) => {
      t.stop();
    });
    for (const ch of Object.values(r.channels)) ch?.stop?.();
    await r.audio.close().catch(() => undefined);
  }, [desktop, localParticipant]);

  const start = useCallback(async () => {
    if (rig.current !== null) return;
    if (localParticipant.isScreenShareEnabled) await localParticipant.setScreenShareEnabled(false);
    const capture = SHARE_PRESETS.game.capture;
    const display = await navigator.mediaDevices.getDisplayMedia({
      video: { frameRate: FPS, width: WIDTH, height: HEIGHT },
      audio: typeof capture.audio === 'object' ? capture.audio : true,
      systemAudio: 'include',
      selfBrowserSurface: 'exclude',
    } as DisplayMediaStreamOptions);
    const [videoTrack] = display.getVideoTracks();
    if (videoTrack === undefined) return;
    videoTrack.contentHint = 'motion';

    const game = document.createElement('video');
    game.muted = true;
    game.playsInline = true;
    game.srcObject = display;
    await game.play().catch(() => undefined);

    const canvas = document.createElement('canvas');
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    const ctx = canvas.getContext('2d', { alpha: false });
    const audio = new AudioContext({ latencyHint: 'interactive' });
    const out = audio.createMediaStreamDestination();
    const r: Rig = {
      display,
      game,
      cam: null,
      canvas,
      audio,
      out,
      channels: { game: undefined, mic: undefined, music: undefined },
      published: [],
      recorder: null,
      chunks: [],
      stopDraw: () => undefined,
    };
    rig.current = r;
    if (display.getAudioTracks().length > 0)
      addChannel('game', audio.createMediaStreamSource(display));

    // Draw at 60 fps while visible; a timer keeps the stream alive in the background.
    let raf = 0;
    let timer: ReturnType<typeof setInterval> | undefined;
    let tick = 0;
    const draw = () => {
      if (ctx === null) return;
      const l = layout(sceneRef.current, WIDTH, HEIGHT, {
        gameW: game.videoWidth,
        gameH: game.videoHeight,
        hasCam: r.cam !== null,
      });
      ctx.fillStyle = '#05060a';
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
      if (l.game !== null) ctx.drawImage(game, l.game.x, l.game.y, l.game.w, l.game.h);
      if (l.card !== null) {
        const g = ctx.createLinearGradient(0, 0, WIDTH, HEIGHT);
        g.addColorStop(0, '#1e1b4b');
        g.addColorStop(1, '#7f1d1d');
        ctx.fillStyle = g;
        ctx.fillRect(0, 0, WIDTH, HEIGHT);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'center';
        ctx.font = '700 110px system-ui, sans-serif';
        ctx.fillText(
          l.card === 'starting' ? textRef.current.starting : textRef.current.brb,
          WIDTH / 2,
          HEIGHT / 2,
        );
        ctx.font = '500 44px system-ui, sans-serif';
        ctx.globalAlpha = 0.7;
        ctx.fillText(textRef.current.name, WIDTH / 2, HEIGHT / 2 + 90);
        ctx.globalAlpha = 1;
      }
      if (l.cam !== null && r.cam !== null) {
        const c = l.cam;
        ctx.save();
        ctx.beginPath();
        ctx.roundRect(c.x, c.y, c.w, c.h, 24);
        ctx.clip();
        ctx.drawImage(r.cam.video, c.x, c.y, c.w, c.h);
        ctx.restore();
        ctx.strokeStyle = 'rgba(255,255,255,0.85)';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.roundRect(c.x, c.y, c.w, c.h, 24);
        ctx.stroke();
      }
      // Meters at ~10 Hz.
      if (++tick % 6 === 0) {
        const block = new Float32Array(1024);
        const next: Levels = { game: -60, mic: -60, music: -60 };
        for (const id of Object.keys(next) as ChannelId[]) {
          const meter = r.channels[id]?.meter;
          if (meter === undefined) continue;
          meter.getFloatTimeDomainData(block);
          next[id] = dbfs(rms(block));
        }
        setLevels(next);
      }
    };
    const loop = () => {
      draw();
      raf = requestAnimationFrame(loop);
    };
    const onVisibility = () => {
      clearInterval(timer);
      cancelAnimationFrame(raf);
      if (document.hidden) timer = setInterval(draw, 1000 / 30);
      else raf = requestAnimationFrame(loop);
    };
    document.addEventListener('visibilitychange', onVisibility);
    onVisibility();
    r.stopDraw = () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };

    const [canvasTrack] = canvas.captureStream(FPS).getVideoTracks();
    const [mixTrack] = out.stream.getAudioTracks();
    const publish = SHARE_PRESETS.game.publish;
    if (canvasTrack !== undefined)
      r.published.push(
        await localParticipant.publishTrack(canvasTrack, {
          ...publish,
          source: Track.Source.ScreenShare,
          name: 'studio',
        }),
      );
    if (mixTrack !== undefined)
      r.published.push(
        await localParticipant.publishTrack(mixTrack, {
          ...publish,
          source: Track.Source.ScreenShareAudio,
          name: 'studio-audio',
        }),
      );
    videoTrack.addEventListener('ended', () => {
      void stop();
    });
    setSourceLabel(videoTrack.label);
    setActive(true);
    await feedDesktop(false, []).catch(() => undefined);
  }, [addChannel, feedDesktop, localParticipant, stop]);

  const toggleCam = useCallback(async () => {
    const r = rig.current;
    if (r === null) return;
    if (r.cam !== null) {
      r.cam.stream.getTracks().forEach((t) => {
        t.stop();
      });
      r.cam = null;
      setCamOn(false);
      return;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { width: 1280, height: 720 },
    });
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    await video.play().catch(() => undefined);
    r.cam = { stream, video };
    setCamOn(true);
  }, []);

  const toggleMic = useCallback(async () => {
    const r = rig.current;
    if (r === null) return;
    if (r.channels.mic !== undefined) {
      r.channels.mic.stop?.();
      r.channels.mic.gain.disconnect();
      r.channels.mic = undefined;
      return false;
    }
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    });
    addChannel('mic', r.audio.createMediaStreamSource(stream), () => {
      stream.getTracks().forEach((t) => {
        t.stop();
      });
    });
    setChannels((c) => ({ ...c }));
    return true;
  }, [addChannel]);

  const playMusic = useCallback(
    (file: File) => {
      const r = rig.current;
      if (r === null) return;
      const el = new Audio(URL.createObjectURL(file));
      el.loop = true;
      addChannel('music', r.audio.createMediaElementSource(el), () => {
        el.pause();
        URL.revokeObjectURL(el.src);
      });
      setChannels((c) => ({ ...c }));
      void el.play();
    },
    [addChannel],
  );

  const toggleRecording = useCallback(async () => {
    const r = rig.current;
    if (r === null) return;
    if (desktop?.ffmpeg === true) {
      const next = recording === null;
      await feedDesktop(next, directRtmp);
      setRecording(next ? Date.now() : null);
      return;
    }
    // Browser: record WebM in memory and download it when stopped.
    if (r.recorder?.state === 'recording') {
      r.recorder.stop();
      setRecording(null);
      return;
    }
    const stream = new MediaStream([
      ...r.canvas.captureStream(FPS).getVideoTracks(),
      ...r.out.stream.getAudioTracks(),
    ]);
    const mime = pickMimeType((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(stream, {
      ...(mime === null ? {} : { mimeType: mime }),
      videoBitsPerSecond: VIDEO_BPS,
    });
    r.chunks = [];
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) r.chunks.push(e.data);
    };
    recorder.onstop = () => {
      const blob = new Blob(r.chunks, { type: mime ?? 'video/webm' });
      r.chunks = [];
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName('watchalong', new Date(), 'webm');
      a.click();
      setTimeout(() => {
        URL.revokeObjectURL(a.href);
      }, 10_000);
    };
    recorder.start(1000);
    r.recorder = recorder;
    setRecording(Date.now());
  }, [desktop, directRtmp, feedDesktop, recording]);

  const setDirect = useCallback(
    async (urls: string[]) => {
      setDirectRtmp(urls);
      await feedDesktop(recording !== null, urls);
    },
    [feedDesktop, recording],
  );

  const clip = useCallback((seconds: number) => saveClip(seconds), []);

  useEffect(
    () => () => {
      void stop();
    },
    // Tear down only on unmount.
    [],
  );

  return {
    active,
    scene,
    setScene,
    channels,
    setChannel: (id: ChannelId, patch: Partial<ChannelState>) => {
      setChannels((c) => ({ ...c, [id]: { ...c[id], ...patch } }));
    },
    hasChannel: (id: ChannelId) => rig.current?.channels[id] !== undefined,
    levels,
    camOn,
    recording,
    sourceLabel,
    desktop,
    directRtmp,
    start,
    stop,
    toggleCam,
    toggleMic,
    playMusic,
    toggleRecording,
    setDirect,
    clip,
  };
}

export type Studio = ReturnType<typeof useStudio>;
