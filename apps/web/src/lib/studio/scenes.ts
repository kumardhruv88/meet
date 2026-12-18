/**
 * Go Live scenes (docs/17 GL-3) and their layout on a 16:9 canvas. Pure
 * geometry so the compositor only has to draw what this returns.
 */

export type SceneId = 'main' | 'game' | 'starting' | 'brb';

export const SCENES: readonly { id: SceneId; hotkey: string }[] = [
  { id: 'main', hotkey: '1' },
  { id: 'game', hotkey: '2' },
  { id: 'starting', hotkey: '3' },
  { id: 'brb', hotkey: '4' },
];

export const sceneForKey = (key: string): SceneId | null =>
  SCENES.find((s) => s.hotkey === key)?.id ?? null;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SceneLayout {
  /** Where the game goes (letterboxed to keep its aspect), or null when hidden. */
  game: Rect | null;
  /** The webcam picture-in-picture, or null. */
  cam: Rect | null;
  /** A full-screen title card instead of the game. */
  card: 'starting' | 'brb' | null;
}

/** Fits a `srcW×srcH` picture inside `box`, centred, keeping its aspect. */
export function fit(srcW: number, srcH: number, box: Rect): Rect {
  if (srcW <= 0 || srcH <= 0) return box;
  const scale = Math.min(box.w / srcW, box.h / srcH);
  const w = Math.round(srcW * scale);
  const h = Math.round(srcH * scale);
  return { x: box.x + Math.round((box.w - w) / 2), y: box.y + Math.round((box.h - h) / 2), w, h };
}

/** Webcam size: 22 % of the canvas width, 16:9, inset from the bottom-right corner. */
export function camRect(width: number, height: number): Rect {
  const w = Math.round(width * 0.22);
  const h = Math.round((w * 9) / 16);
  const margin = Math.round(width * 0.02);
  return { x: width - w - margin, y: height - h - margin, w, h };
}

export function layout(
  scene: SceneId,
  width: number,
  height: number,
  source: { gameW: number; gameH: number; hasCam: boolean },
): SceneLayout {
  const full = { x: 0, y: 0, w: width, h: height };
  switch (scene) {
    case 'main':
      return {
        game: fit(source.gameW, source.gameH, full),
        cam: source.hasCam ? camRect(width, height) : null,
        card: null,
      };
    case 'game':
      return { game: fit(source.gameW, source.gameH, full), cam: null, card: null };
    case 'starting':
    case 'brb':
      // The cam stays in the corner so viewers still see the streamer.
      return { game: null, cam: source.hasCam ? camRect(width, height) : null, card: scene };
  }
}
