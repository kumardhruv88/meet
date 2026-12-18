import { describe, expect, it } from 'vitest';
import {
  STREAM_CHAT_LIMIT,
  appendStreamChat,
  parseIrcLine,
  twitchChannel,
  twitchJoinLines,
  type StreamChatMessage,
} from './stream-chat';

describe('twitch channels', () => {
  it('accepts names and channel urls', () => {
    expect(twitchChannel('ShroudLive')).toBe('shroudlive');
    expect(twitchChannel('#pokimane')).toBe('pokimane');
    expect(twitchChannel('https://www.twitch.tv/Some_Streamer/')).toBe('some_streamer');
    expect(twitchChannel('twitch.tv/abc')).toBe('abc');
    expect(twitchChannel('https://youtube.com/@x')).toBeNull();
    expect(twitchChannel('no spaces')).toBeNull();
    expect(twitchChannel('ab')).toBeNull();
  });

  it('logs in anonymously and joins the channel', () => {
    expect(twitchJoinLines('abc', () => 0)).toEqual([
      'CAP REQ :twitch.tv/tags',
      'PASS SCHMOOPIIE',
      'NICK justinfan10000',
      'JOIN #abc',
    ]);
  });
});

describe('irc lines', () => {
  it('parses chat messages with tags', () => {
    const line =
      '@badge-info=;color=#FF4500;display-name=Neo\\sOne;id=m-1;tmi-sent-ts=1700000000000 :neo!neo@neo.tmi.twitch.tv PRIVMSG #abc :GG that clutch';
    expect(parseIrcLine(line)).toEqual({
      kind: 'message',
      message: {
        id: 'm-1',
        platform: 'twitch',
        author: 'Neo One',
        colour: '#FF4500',
        text: 'GG that clutch',
        at: 1_700_000_000_000,
      },
    });
  });

  it('handles actions, missing tags, pings and other commands', () => {
    const action = parseIrcLine(':bob!bob@x PRIVMSG #abc :\u0001ACTION waves\u0001', 5);
    expect(action).toMatchObject({
      message: { author: 'bob', text: 'waves', colour: null, id: 'bob:5', at: 5 },
    });
    expect(parseIrcLine('@color=red :bob!b@x PRIVMSG #abc :hi', 1)).toMatchObject({
      message: { colour: null },
    });
    expect(parseIrcLine('PING :tmi.twitch.tv')).toEqual({
      kind: 'ping',
      reply: 'PONG :tmi.twitch.tv',
    });
    expect(parseIrcLine(':justinfan1!justinfan1@x JOIN #abc')).toEqual({ kind: 'joined' });
    expect(parseIrcLine(':tmi.twitch.tv 001 justinfan1 :Welcome')).toEqual({ kind: 'other' });
    expect(parseIrcLine(':a!a@x PART #abc')).toEqual({ kind: 'other' });
  });
});

describe('appendStreamChat', () => {
  const msg = (id: string): StreamChatMessage => ({
    id,
    platform: 'twitch',
    author: 'a',
    colour: null,
    text: id,
    at: 0,
  });

  it('drops duplicates and keeps the newest messages', () => {
    expect(appendStreamChat([msg('1')], [msg('1'), msg('2'), msg('2')]).map((m) => m.id)).toEqual([
      '1',
      '2',
    ]);
    const many = Array.from({ length: STREAM_CHAT_LIMIT + 5 }, (_, i) => msg(String(i)));
    const kept = appendStreamChat([], many);
    expect(kept).toHaveLength(STREAM_CHAT_LIMIT);
    expect(kept[0]?.id).toBe('5');
  });
});
