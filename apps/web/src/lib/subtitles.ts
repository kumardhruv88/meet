/**
 * SRT and WebVTT subtitles for local file mode: parsed once, then the host
 * sends the current line to the room as the movie plays.
 */
export interface Cue {
  start: number;
  end: number;
  text: string;
}

const TIME = /(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})/;

function seconds(raw: string): number | null {
  const m = TIME.exec(raw);
  if (m === null) return null;
  const ms = Number((m[4] ?? '0').padEnd(3, '0'));
  return Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000;
}

/** Parses SRT or VTT text; cues come back sorted, with markup removed. */
export function parseSubtitles(text: string): Cue[] {
  const cues: Cue[] = [];
  const blocks = text
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/);
  for (const block of blocks) {
    const lines = block.split('\n');
    const timing = lines.findIndex((l) => l.includes('-->'));
    if (timing === -1) continue;
    const [from = '', to = ''] = (lines[timing] ?? '').split('-->');
    const start = seconds(from);
    const end = seconds(to);
    if (start === null || end === null || end <= start) continue;
    const body = lines
      .slice(timing + 1)
      .join('\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\{\\[^}]*\}/g, '')
      .trim();
    if (body !== '') cues.push({ start, end, text: body.slice(0, 500) });
  }
  return cues.sort((a, b) => a.start - b.start);
}

/** The line on screen at `time` (binary search), or '' between lines. */
export function cueAt(cues: readonly Cue[], time: number): string {
  let lo = 0;
  let hi = cues.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((cues[mid]?.start ?? Infinity) <= time) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  // Overlapping cues: walk back to any earlier line still showing.
  const lines: string[] = [];
  for (let i = found; i >= 0 && i > found - 4; i--) {
    const cue = cues[i];
    if (cue !== undefined && cue.end > time) lines.unshift(cue.text);
  }
  return lines.join('\n');
}
