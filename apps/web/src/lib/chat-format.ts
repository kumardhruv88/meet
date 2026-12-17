/**
 * Markdown-lite for chat (docs/09 §2): `code`, **bold**, *italic*, ||spoiler||,
 * http(s) links, @mentions and media timestamps (1:02:13). The parser returns a
 * small tree that the UI renders as React elements, so text is always escaped and
 * no HTML from a message can ever reach the DOM.
 */
export type ChatNode =
  | { type: 'text'; text: string }
  | { type: 'break' }
  | { type: 'code'; text: string }
  | { type: 'bold' | 'italic' | 'spoiler'; children: ChatNode[] }
  | { type: 'link'; href: string; text: string }
  | { type: 'mention'; username: string }
  | { type: 'time'; seconds: number; text: string };

const TOKEN =
  /(`[^`\n]+`)|(\|\|[^\n]+?\|\|)|(\*\*[^\n]+?\*\*)|(\*[^*\s\n][^*\n]*?\*)|(_[^_\s\n][^_\n]*?_)|(https?:\/\/[^\s<>"']+)|(@[a-z0-9_]{3,20}\b)|(\b(?:\d{1,2}:)?[0-5]?\d:[0-5]\d\b)|(\n)/gi;

/** Punctuation that usually ends a sentence rather than a URL. */
const TRAILING = /[.,!?;:)\]}'"]+$/;

/** `1:02:13` or `2:30` → seconds, or null when it is not a sensible time. */
export function parseTimestamp(text: string): number | null {
  const parts = text.split(':').map(Number);
  if (parts.some((p) => !Number.isInteger(p) || p < 0)) return null;
  const [a = 0, b = 0, c] = parts;
  if (c === undefined) return b < 60 ? a * 60 + b : null;
  return b < 60 && c < 60 ? a * 3600 + b * 60 + c : null;
}

function safeHref(raw: string): string | null {
  try {
    const url = new URL(raw);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function parseChat(input: string, depth = 0): ChatNode[] {
  const nodes: ChatNode[] = [];
  const pushText = (text: string) => {
    if (text === '') return;
    const last = nodes.at(-1);
    if (last?.type === 'text') last.text += text;
    else nodes.push({ type: 'text', text });
  };

  let index = 0;
  for (const match of input.matchAll(new RegExp(TOKEN.source, TOKEN.flags))) {
    const [token] = match;
    const start = match.index;
    pushText(input.slice(index, start));
    index = start + token.length;

    const [, code, spoiler, bold, star, underscore, link, mention, time, newline] = match;
    // Formatting nests at most a few levels deep; beyond that it is plain text.
    const inner = (text: string) =>
      depth < 3 ? parseChat(text, depth + 1) : [{ type: 'text' as const, text }];

    if (code !== undefined) nodes.push({ type: 'code', text: code.slice(1, -1) });
    else if (spoiler !== undefined)
      nodes.push({ type: 'spoiler', children: inner(spoiler.slice(2, -2)) });
    else if (bold !== undefined) nodes.push({ type: 'bold', children: inner(bold.slice(2, -2)) });
    else if (star !== undefined || underscore !== undefined)
      nodes.push({ type: 'italic', children: inner((star ?? underscore ?? '').slice(1, -1)) });
    else if (link !== undefined) {
      const trailing = TRAILING.exec(link)?.[0] ?? '';
      const raw = trailing === '' ? link : link.slice(0, -trailing.length);
      const href = safeHref(raw);
      if (href === null) pushText(link);
      else {
        nodes.push({ type: 'link', href, text: raw });
        pushText(trailing);
      }
    } else if (mention !== undefined)
      nodes.push({ type: 'mention', username: mention.slice(1).toLowerCase() });
    else if (time !== undefined) {
      const seconds = parseTimestamp(time);
      if (seconds === null) pushText(time);
      else nodes.push({ type: 'time', seconds, text: time });
    } else if (newline !== undefined) nodes.push({ type: 'break' });
  }
  pushText(input.slice(index));
  return nodes;
}

/** Usernames mentioned in a message (for highlighting "you were mentioned"). */
export function mentionsOf(nodes: ChatNode[]): string[] {
  const out: string[] = [];
  for (const n of nodes) {
    if (n.type === 'mention') out.push(n.username);
    else if ('children' in n) out.push(...mentionsOf(n.children));
  }
  return out;
}
