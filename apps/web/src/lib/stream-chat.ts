/**
 * Unified stream chat (docs/17 §5): while a room is live on Twitch, its chat
 * shows next to the room's own. Twitch chat is read anonymously over its
 * public IRC WebSocket, so no keys or sign-in are needed.
 */

export const TWITCH_IRC = 'wss://irc-ws.chat.twitch.tv:443';
export const STREAM_CHAT_LIMIT = 200;

export interface StreamChatMessage {
  id: string;
  platform: 'twitch';
  author: string;
  /** `#rrggbb` from the viewer's Twitch settings, or null. */
  colour: string | null;
  text: string;
  at: number;
}

/** A Twitch channel login from a channel name or URL, or null if it isn't one. */
export function twitchChannel(input: string): string | null {
  const trimmed = input.trim();
  const fromUrl = /^(?:https?:\/\/)?(?:www\.|m\.)?twitch\.tv\/([A-Za-z0-9_]{3,25})\/?$/i.exec(
    trimmed,
  );
  const name = fromUrl?.[1] ?? trimmed.replace(/^#/, '');
  return /^[A-Za-z0-9_]{3,25}$/.test(name) ? name.toLowerCase() : null;
}

/** The lines that log in anonymously (read-only) and join one channel. */
export function twitchJoinLines(channel: string, random = Math.random): string[] {
  const nick = `justinfan${String(10_000 + Math.floor(random() * 80_000))}`;
  return ['CAP REQ :twitch.tv/tags', 'PASS SCHMOOPIIE', `NICK ${nick}`, `JOIN #${channel}`];
}

function unescapeTag(value: string): string {
  return value.replace(/\\(.)/g, (_, c: string) =>
    c === 's' ? ' ' : c === ':' ? ';' : c === 'r' ? '\r' : c === 'n' ? '\n' : c,
  );
}

export type IrcEvent =
  | { kind: 'message'; message: StreamChatMessage }
  | { kind: 'ping'; reply: string }
  | { kind: 'joined' }
  | { kind: 'other' };

/** Parses one IRC line from Twitch (with IRCv3 tags). */
export function parseIrcLine(line: string, now = Date.now()): IrcEvent {
  if (line.startsWith('PING')) return { kind: 'ping', reply: line.replace(/^PING/, 'PONG') };
  let rest = line;
  const tags: Record<string, string> = {};
  if (rest.startsWith('@')) {
    const space = rest.indexOf(' ');
    for (const pair of rest.slice(1, space).split(';')) {
      const eq = pair.indexOf('=');
      if (eq > 0) tags[pair.slice(0, eq)] = unescapeTag(pair.slice(eq + 1));
    }
    rest = rest.slice(space + 1);
  }
  const match = /^:([^!\s]+)(?:![^\s]+)? (\S+) (#\S+)(?: :(.*))?$/.exec(rest);
  if (match === null) return { kind: 'other' };
  const [, nick = '', command, , text = ''] = match;
  if (command === 'JOIN' || command === 'ROOMSTATE') return { kind: 'joined' };
  if (command !== 'PRIVMSG') return { kind: 'other' };
  const colour =
    tags.color !== undefined && /^#[0-9A-Fa-f]{6}$/.test(tags.color) ? tags.color : null;
  // `/me` actions arrive wrapped in CTCP ACTION markers.
  const CTCP = '\u0001';
  const body = text.startsWith(`${CTCP}ACTION `) && text.endsWith(CTCP) ? text.slice(8, -1) : text;
  return {
    kind: 'message',
    message: {
      id: tags.id ?? `${nick}:${String(now)}`,
      platform: 'twitch',
      author:
        tags['display-name'] !== undefined && tags['display-name'] !== ''
          ? tags['display-name']
          : nick,
      colour,
      text: body.slice(0, 500),
      at: Number(tags['tmi-sent-ts'] ?? now) || now,
    },
  };
}

/** Appends new messages, dropping duplicates and keeping the newest STREAM_CHAT_LIMIT. */
export function appendStreamChat(
  list: readonly StreamChatMessage[],
  incoming: readonly StreamChatMessage[],
): StreamChatMessage[] {
  const seen = new Set(list.map((m) => m.id));
  const fresh = incoming.filter((m) => !seen.has(m.id) && (seen.add(m.id), true));
  return [...list, ...fresh].slice(-STREAM_CHAT_LIMIT);
}
