'use client';

import { MessageSquare } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';
import {
  TWITCH_IRC,
  appendStreamChat,
  parseIrcLine,
  twitchChannel,
  twitchJoinLines,
  type StreamChatMessage,
} from '../../lib/stream-chat';

const STORAGE_KEY = 'wa.streamChat.twitch';
type Status = 'connecting' | 'live' | 'error';

/** Read-only Twitch chat for one channel, reconnecting with backoff. Mount once per channel. */
export function useTwitchChat(channel: string): { messages: StreamChatMessage[]; status: Status } {
  const [messages, setMessages] = useState<StreamChatMessage[]>([]);
  const [status, setStatus] = useState<Status>('connecting');

  useEffect(() => {
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let attempt = 0;
    let closed = false;
    // Batch renders: busy channels send dozens of lines a second.
    let pending: StreamChatMessage[] = [];
    const flush = window.setInterval(() => {
      if (pending.length === 0) return;
      const batch = pending;
      pending = [];
      setMessages((list) => appendStreamChat(list, batch));
    }, 250);

    const connect = () => {
      const ws = new WebSocket(TWITCH_IRC);
      socket = ws;
      ws.onopen = () => {
        for (const line of twitchJoinLines(channel)) ws.send(line);
      };
      ws.onmessage = (event: MessageEvent<string>) => {
        for (const line of event.data.split('\r\n')) {
          if (line === '') continue;
          const parsed = parseIrcLine(line);
          if (parsed.kind === 'ping') ws.send(parsed.reply);
          else if (parsed.kind === 'joined') {
            attempt = 0;
            setStatus('live');
          } else if (parsed.kind === 'message') pending.push(parsed.message);
        }
      };
      ws.onclose = () => {
        if (closed) return;
        setStatus('error');
        attempt += 1;
        retry = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** attempt));
      };
    };
    connect();

    return () => {
      closed = true;
      window.clearTimeout(retry);
      window.clearInterval(flush);
      socket?.close();
    };
  }, [channel]);

  return { messages, status };
}

/** Live panel section: pick a Twitch channel and read its chat beside the call. */
export function StreamChat() {
  const t = useTranslations('live');
  const [channel, setChannel] = useState<string | null>(() =>
    typeof window === 'undefined' ? null : twitchChannel(localStorage.getItem(STORAGE_KEY) ?? ''),
  );
  const [draft, setDraft] = useState(channel ?? '');
  const [invalid, setInvalid] = useState(false);

  const submit = (event: { preventDefault: () => void }) => {
    event.preventDefault();
    if (draft.trim() === '') {
      setInvalid(false);
      setChannel(null);
      localStorage.removeItem(STORAGE_KEY);
      return;
    }
    const next = twitchChannel(draft);
    setInvalid(next === null);
    if (next === null) return;
    setChannel(next);
    localStorage.setItem(STORAGE_KEY, next);
  };

  return (
    <section className="space-y-2">
      <h3 className="flex items-center gap-1.5 text-[12px] font-medium uppercase tracking-wider text-fg-3">
        <MessageSquare aria-hidden className="size-3.5" />
        {t('streamChat')}
      </h3>
      <form onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor="stream-chat-channel">
          {t('streamChat_channel')}
        </label>
        <input
          id="stream-chat-channel"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value);
          }}
          placeholder={t('streamChat_placeholder')}
          aria-invalid={invalid}
          className="h-9 min-w-0 flex-1 rounded-[8px] border border-white/10 bg-white/5 px-3 text-[13px] placeholder:text-fg-3 focus-visible:outline-2 focus-visible:outline-accent"
        />
        <button
          type="submit"
          className="h-9 rounded-[8px] bg-white/10 px-3 text-[13px] font-medium hover:bg-white/15"
        >
          {t('streamChat_show')}
        </button>
      </form>
      {invalid ? <p className="text-[12px] text-accent">{t('streamChat_invalid')}</p> : null}
      {channel === null ? null : <TwitchFeed key={channel} channel={channel} />}
    </section>
  );
}

function TwitchFeed({ channel }: { channel: string }) {
  const t = useTranslations('live');
  const { messages, status } = useTwitchChat(channel);
  const listRef = useRef<HTMLOListElement>(null);

  useEffect(() => {
    const list = listRef.current;
    if (list === null) return;
    // Stick to the bottom unless the viewer scrolled up to read.
    if (list.scrollHeight - list.scrollTop - list.clientHeight < 80) {
      list.scrollTop = list.scrollHeight;
    }
  }, [messages]);

  return (
    <div className="space-y-1">
      <p
        className={`text-right text-[11px] ${status === 'live' ? 'text-emerald-300' : 'text-fg-3'}`}
      >
        {t(`streamChat_${status}`)}
      </p>
      <ol
        ref={listRef}
        aria-live="polite"
        aria-label={t('streamChat')}
        className="h-56 space-y-1 overflow-y-auto rounded-[10px] bg-black/30 p-2 text-[13px] leading-snug"
      >
        {messages.length === 0 ? (
          <li className="p-2 text-center text-fg-3">{t('streamChat_empty')}</li>
        ) : (
          messages.map((m) => (
            <li key={m.id} className="break-words">
              <span className="font-semibold" style={{ color: m.colour ?? '#a78bfa' }}>
                {m.author}
              </span>
              <span className="text-fg-3">: </span>
              <span className="text-fg-1">{m.text}</span>
            </li>
          ))
        )}
      </ol>
    </div>
  );
}
