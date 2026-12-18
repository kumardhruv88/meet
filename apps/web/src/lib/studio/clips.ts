/**
 * Clip and recording helpers shared by the browser recorder and the desktop
 * pipeline (docs/17 GL-7/GL-8).
 */

export const CLIP_LENGTHS = [30, 60] as const;
export type ClipLength = (typeof CLIP_LENGTHS)[number];

/** The recorder's codec: VP9 or VP8 with Opus in WebM, whatever the browser has. */
export function pickMimeType(isSupported: (type: string) => boolean): string | null {
  for (const type of ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'])
    if (isSupported(type)) return type;
  return null;
}

/** `watchalong-2026-12-18-21-04-05.webm` */
export function fileName(prefix: string, at: Date, ext: string): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${String(at.getFullYear())}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}-${pad(at.getHours())}-${pad(at.getMinutes())}-${pad(at.getSeconds())}`;
  return `${prefix}-${stamp}.${ext}`;
}

/** `1:05:09` style duration for the recording badge. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${String(h)}:${pad(m)}:${pad(s % 60)}` : `${pad(m)}:${pad(s % 60)}`;
}
