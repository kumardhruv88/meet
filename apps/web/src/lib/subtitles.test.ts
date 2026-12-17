import { describe, expect, it } from 'vitest';
import { cueAt, parseSubtitles } from './subtitles';

describe('subtitles', () => {
  it('reads SRT and VTT and finds the line on screen', () => {
    const srt =
      '1\r\n00:00:01,000 --> 00:00:03,500\r\n<i>Hello</i> there\r\n\r\n2\r\n00:00:04,000 --> 00:00:05,000\r\nBye\r\n';
    const cues = parseSubtitles(srt);
    expect(cues).toEqual([
      { start: 1, end: 3.5, text: 'Hello there' },
      { start: 4, end: 5, text: 'Bye' },
    ]);
    expect(cueAt(cues, 2)).toBe('Hello there');
    expect(cueAt(cues, 3.8)).toBe('');
    expect(cueAt(cues, 4.5)).toBe('Bye');

    const vtt = 'WEBVTT\n\n00:01.5 --> 00:02.000 align:center\nShort';
    expect(parseSubtitles(vtt)).toEqual([{ start: 1.5, end: 2, text: 'Short' }]);
  });
});
