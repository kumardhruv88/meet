/**
 * Bridge to the WatchAlong desktop app (Tauri, apps/desktop). In a browser
 * every call resolves to "not available", so features degrade quietly.
 */

interface TauriInternals {
  invoke: <T>(cmd: string, args?: unknown) => Promise<T>;
}

function internals(): TauriInternals | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { __TAURI_INTERNALS__?: TauriInternals };
  return w.__TAURI_INTERNALS__ ?? null;
}

export const isDesktop = (): boolean => internals() !== null;

export interface DesktopCapabilities {
  version: string;
  /** FFmpeg found on this computer (recording, clips, direct RTMP need it). */
  ffmpeg: boolean;
  /** The H.264 encoder FFmpeg will use: `h264_nvenc`, `h264_amf`, `h264_qsv`, `h264_videotoolbox` or `libx264`. */
  encoder: string | null;
}

export interface PipelineOptions {
  /** Full RTMP(S) URLs including the key: the streamer's own upload (client-direct). */
  rtmp: string[];
  /** Write an MP4 to the Videos folder. */
  record: boolean;
  /** Seconds of video kept for clips (0 turns the ring buffer off). */
  clipSeconds: number;
  fps: number;
  videoKbps: number;
}

export interface PipelineState {
  running: boolean;
  recordPath: string | null;
}

async function call<T>(cmd: string, args?: unknown): Promise<T> {
  const tauri = internals();
  if (tauri === null) throw new Error('The desktop app is needed for this.');
  return tauri.invoke<T>(cmd, args);
}

export const desktopCapabilities = (): Promise<DesktopCapabilities | null> =>
  internals() === null ? Promise.resolve(null) : call<DesktopCapabilities>('studio_capabilities');

export const pipelineStart = (options: PipelineOptions) =>
  call<PipelineState>('pipeline_start', { options });

/** Sends one WebM chunk from the recorder to FFmpeg (raw bytes, no JSON). */
export const pipelineWrite = (chunk: Uint8Array) => call<undefined>('pipeline_write', chunk);

export const pipelineStop = () => call<PipelineState>('pipeline_stop');

/** Saves the last `seconds` as an MP4 and resolves its path. */
export const saveClip = (seconds: number) => call<string>('clip_save', { seconds });

export const revealFile = (path: string) => call<undefined>('reveal_file', { path });
